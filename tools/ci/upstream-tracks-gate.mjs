// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Per-track upstream gate for upstream-sync.yml.
// Tracks stable (kimi-code-desktop@X.Y.Z) and canary (kimi-code-desktop@X.Y.Z-canary.*) separately:
// - within each track, target is the newest tag belonging ONLY to that track (never compared across tracks);
// - target track tag is skipped when our repo already has a non-draft Release at its track tag with
//   an uploaded Kimi installer asset (self-healing if a release or asset was deleted);
// - per-track failure pause (user rule): if that track's last executed build job (job name `track-<id>`)
//   failed/was cancelled on the SAME repo head_sha and no new commit has landed on our repo since,
//   skip that track (other track is unaffected). workflow_dispatch with force=true overrides.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { readUpstream } from '../lib/upstream.mjs';
import {
  trackOfUpstreamTag,
  selectNewestUpstreamTagForTrack,
  trackReleaseTagForUpstream,
  readTracksConfig,
} from '../release/tracks.mjs';

export function pickRelevantPriorTrackRun(runs, jobsByRunId, track) {
  const jobName = `track-${track}`;
  const completed = (runs ?? [])
    .filter((r) => r && r.status === 'completed')
    .sort((a, b) => Date.parse(b.created_at ?? 0) - Date.parse(a.created_at ?? 0));
  for (const run of completed) {
    const jobs = jobsByRunId[run.id] ?? [];
    const job = jobs.find((j) => j && j.name === jobName);
    if (!job || job.conclusion === 'skipped') continue;
    return { conclusion: job.conclusion, headSha: run.head_sha, createdAt: run.created_at };
  }
  return null;
}

export function decideTrack({ track, targetTag, alreadyPublished, headSha, previous, force = false }) {
  if (!targetTag || trackOfUpstreamTag(targetTag) !== track) {
    return { run: false, track, tag: targetTag ?? null, reason: 'no-upstream-tag-in-track' };
  }
  if (force) return { run: true, track, tag: targetTag, reason: 'forced' };
  if (previous && previous.conclusion !== 'success' && previous.headSha === headSha) {
    return { run: false, track, tag: targetTag, reason: 'previous-run-failed-and-repo-unchanged' };
  }
  if (alreadyPublished) {
    return { run: false, track, tag: targetTag, reason: 'track-release-already-up-to-date' };
  }
  return { run: true, track, tag: targetTag, reason: 'new-or-missing-track-release' };
}

export function decideAllTracks({ tags, releases, headSha, previousByTrack, force = false, cfg = readTracksConfig() }) {
  const readyReleaseTags = new Set(
    (releases ?? [])
      .filter((r) => r && r.draft !== true)
      .filter((r) => (r.assets ?? []).some((a) => /^kimi-code-win7-.+-win-x64\.exe$/.test(a.name ?? '') && a.state === 'uploaded'))
      .map((r) => r.tag_name),
  );
  const decisions = cfg.tracks.map((t) => {
    const targetTag = selectNewestUpstreamTagForTrack(tags, t.id, cfg);
    const releaseTag = targetTag ? trackReleaseTagForUpstream(targetTag, cfg) : null;
    return decideTrack({
      track: t.id,
      targetTag,
      alreadyPublished: Boolean(releaseTag && readyReleaseTags.has(releaseTag)),
      headSha,
      previous: previousByTrack?.[t.id] ?? null,
      force,
    });
  });
  const include = decisions
    .filter((d) => d.run)
    .map((d) => ({ track: d.track, tag: d.tag, release_tag: trackReleaseTagForUpstream(d.tag, cfg) }));
  return { decisions, include };
}

function remoteTags(repository, pattern = 'refs/tags/kimi-code-desktop@*') {
  const r = spawnSync('git', ['ls-remote', '--tags', '--refs', repository, pattern], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ls-remote failed: ${(r.stderr || '').slice(0, 300)}`);
  return r.stdout
    .split('\n')
    .map((line) => (line.split('\t')[1] ?? '').replace('refs/tags/', '').trim())
    .filter(Boolean);
}

async function apiGet(url, token) {
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'kimi-code-win7-tracks-gate' },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${url}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function fetchReleases(repo, token) {
  const out = [];
  for (let page = 1; page <= 10; page += 1) {
    const batch = await apiGet(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, token);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

async function fetchPreviousByTrack(repo, token, cfg) {
  const runsBody = await apiGet(`https://api.github.com/repos/${repo}/actions/workflows/upstream-sync.yml/runs?per_page=15&status=completed`, token);
  const runs = runsBody.workflow_runs ?? [];
  const jobsByRunId = {};
  const found = {};
  for (const run of runs) {
    const need = cfg.tracks.some((t) => !(t.id in found));
    if (!need) break;
    const jobsBody = await apiGet(`https://api.github.com/repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`, token);
    jobsByRunId[run.id] = jobsBody.jobs ?? [];
    for (const t of cfg.tracks) {
      if (!(t.id in found)) {
        const hit = pickRelevantPriorTrackRun([run], jobsByRunId, t.id);
        if (hit) found[t.id] = hit;
      }
    }
  }
  return found;
}

export async function runGate({ headSha = process.env.GIT_SHA || process.env.GITHUB_SHA, force = false, repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN } = {}) {
  const doc = await readUpstream();
  const cfg = readTracksConfig();
  const tags = remoteTags(doc.repository);
  const releases = repo && token ? await fetchReleases(repo, token) : [];
  const previousByTrack = repo && token ? await fetchPreviousByTrack(repo, token, cfg) : {};
  return decideAllTracks({ tags, releases, headSha, previousByTrack, force, cfg });
}

function writeOutputs(pairs) {
  const lines = Object.entries(pairs).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines, 'utf8');
}

async function main() {
  process.env.NODE_USE_ENV_PROXY ??= '1';
  const force = process.env.FORCE === 'true' || process.env.FORCE === '1';
  try {
    const result = await runGate({ force });
    for (const d of result.decisions) {
      console.log(`track ${d.track}: run=${d.run} reason=${d.reason} target=${d.tag ?? '(none)'}`);
    }
    writeOutputs({ matrix: JSON.stringify(result.include), count: String(result.include.length) });
  } catch (err) {
    console.error(`tracks gate error (build jobs not started, no track failure pause triggered): ${err.stack || err.message}`);
    writeOutputs({ matrix: '[]', count: '0' });
    process.exitCode = 1;
  }
}

if (process.argv[1] && process.argv[1].endsWith('upstream-tracks-gate.mjs')) {
  main();
}
