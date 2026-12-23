// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `node tools/cli.mjs release prune [--mode tracks|latest] [--keep 2] [--tag <tag>] [--dry-run]`
// Retains published GitHub Releases after CI build + publish succeed:
//   mode=tracks (default CI policy): keep the newest release of each upstream track (stable + canary)
//     and delete older same-track releases and legacy non-track v* releases (at most 2 remain).
//   mode=latest: legacy mode keeping the newest `keep` published releases overall.
// Deletes GitHub Release entries only; git tags are left intact. Deletion tolerates HTTP 404 (concurrent
// prune jobs) and verifies the retained set via the API before returning ok.
import { spawnSync } from 'node:child_process';
import { fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';
import { trackOfReleaseTag, trackReleaseTagForUpstream, compareUpstreamTagsInTrack, readTracksConfig } from './tracks.mjs';

function sameRelease(a, b) {
  // A repository has at most one GitHub Release per tag_name, so tag_name is the natural identity.
  if (a.tag_name !== undefined && a.tag_name !== null && b.tag_name !== undefined && b.tag_name !== null) return a.tag_name === b.tag_name;
  return a.id !== undefined && a.id !== null && a.id === b.id;
}

function dateMs(r) {
  const t = Date.parse(r.published_at || r.created_at || '');
  return Number.isFinite(t) ? t : 0;
}

/**
 * Pure selection: among non-draft (published, including prereleases) releases, keep the newest
 * `keep` by published_at/created_at (id descending tie-break). `currentTag` (if present in the list
 * but outside top `keep`) is protected by replacing the oldest kept entry, so `keep` never exceeds
 * the requested count and the release just published can never be pruned by a stale clock tie.
 * Prune list is returned oldest-first so deleting them leaves newer releases available longest.
 */
export function selectReleasesToPrune(releases, { keep = 2, currentTag = null } = {}) {
  const n = Number(keep);
  if (!Number.isInteger(n) || n < 1) throw new Error(`keep must be a positive integer, got ${keep}`);
  const published = (Array.isArray(releases) ? releases : []).filter((r) => r && r.draft !== true);
  const newestFirst = (a, b) => (dateMs(b) - dateMs(a)) || (Number(b.id ?? 0) - Number(a.id ?? 0));
  const oldestFirst = (a, b) => (dateMs(a) - dateMs(b)) || (Number(a.id ?? 0) - Number(b.id ?? 0));
  const sorted = [...published].sort(newestFirst);
  const keepItems = sorted.slice(0, n);

  if (currentTag && !keepItems.some((k) => k.tag_name === currentTag)) {
    const cur = published.find((r) => r.tag_name === currentTag);
    if (cur) {
      keepItems.pop();
      keepItems.push(cur);
      keepItems.sort(newestFirst);
    }
  }

  const toPrune = published.filter((r) => !keepItems.some((k) => sameRelease(k, r))).sort(oldestFirst);
  return {
    keep: keepItems.map((r) => r.tag_name),
    prune: toPrune.map((r) => ({ id: r.id, tag_name: r.tag_name })),
    publishedCountBefore: published.length,
  };
}

/**
 * Track-mode selection: keep at most one release per upstream track (the newest non-draft release
 * whose tag maps to that track via trackOfReleaseTag), and prune every other non-draft release —
 * both older same-track releases and non-track legacy v* releases. Drafts are never touched.
 * Selection is by upstream version newest-first per track; currentTag is accepted for CLI/logging compatibility.
 * 'keep' list is returned in configured track order (stable first, then canary by default).
 */
export function selectTrackReleasesToPrune(releases, { currentTag = null, cfg = readTracksConfig() } = {}) {
  const published = (Array.isArray(releases) ? releases : []).filter((r) => r && r.draft !== true);
  const newestFirst = (a, b) => (dateMs(b) - dateMs(a)) || (Number(b.id ?? 0) - Number(a.id ?? 0));
  const oldestFirst = (a, b) => (dateMs(a) - dateMs(b)) || (Number(a.id ?? 0) - Number(b.id ?? 0));
  const trackIds = cfg.tracks.map((t) => t.id);
  // Order within a track by upstream version/timestamp (NOT published_at): an older upstream build
  // finishing later must never evict the track's newest upstream version.
  const upstreamNewestFirst = (a, b) => {
    const cmp = compareUpstreamTagsInTrack(b.tag_name.slice(cfg.releaseTagPrefix.length), a.tag_name.slice(cfg.releaseTagPrefix.length));
    return cmp !== 0 ? cmp : ((dateMs(b) - dateMs(a)) || (Number(b.id ?? 0) - Number(a.id ?? 0)));
  };
  const keepItems = [];
  for (const tid of trackIds) {
    const group = published.filter((r) => trackOfReleaseTag(r.tag_name, cfg) === tid).sort(upstreamNewestFirst);
    if (group.length) keepItems.push(group[0]);
  }

  keepItems.sort((a, b) => trackIds.indexOf(trackOfReleaseTag(a.tag_name, cfg)) - trackIds.indexOf(trackOfReleaseTag(b.tag_name, cfg)));

  const toPrune = published.filter((r) => !keepItems.some((k) => sameRelease(k, r))).sort(oldestFirst);
  return {
    keep: keepItems.map((r) => r.tag_name),
    prune: toPrune.map((r) => ({ id: r.id, tag_name: r.tag_name })),
    publishedCountBefore: published.length,
  };
}

function repoFromRemote() {
  const r = spawnSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' });
  if (r.status !== 0) fail('no origin remote - pass --repo owner/name or GITHUB_REPOSITORY');
  const m = /github\.com[:/]([^/]+\/[^/.]+)/.exec(r.stdout.trim());
  if (!m) fail(`origin is not a GitHub remote: ${r.stdout.trim()}`);
  return m[1];
}

function ghToken() {
  const fromEnv = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (fromEnv) return fromEnv;
  const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout.trim()) fail('no GitHub token: set GH_TOKEN/GITHUB_TOKEN or sign in with gh auth login');
  return r.stdout.trim();
}

async function api(token, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...(options.headers ?? {}) },
  });
  if (!response.ok) {
    const err = new Error(`${url} -> HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
    err.status = response.status;
    throw err;
  }
  if (response.status === 204) return null;
  return response.json();
}

async function listAllReleases(token, repo) {
  const out = [];
  for (let page = 1; page <= 20; page += 1) {
    const batch = await api(token, `https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`);
    if (!Array.isArray(batch)) fail(`unexpected release list payload from GitHub for ${repo}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

async function deleteRelease(token, repo, id) {
  try {
    await api(token, `https://api.github.com/repos/${repo}/releases/${id}`, { method: 'DELETE' });
    return true;
  } catch (err) {
    if (err.status === 404) return false; // already deleted by a concurrent prune run
    throw err;
  }
}

export async function run(argv) {
  const mode = argv['--mode'] || 'latest';
  if (mode !== 'latest' && mode !== 'tracks') fail(`unknown --mode ${mode} (expected latest or tracks)`);
  const version = (await readJson(resolveRepo('package.json'))).version;
  const cfg = readTracksConfig();
  const trackIds = cfg.tracks.map((t) => t.id);
  const keep = Number(argv['--keep'] ?? 2);
  if (!Number.isInteger(keep) || keep < 1) fail(`--keep must be a positive integer, got ${argv['--keep']}`);
  const upstreamDoc = mode === 'tracks' ? await readJson(resolveRepo('upstream.json')) : null;
  const currentTag = argv['--tag']
    || (mode === 'tracks' ? trackReleaseTagForUpstream(upstreamDoc.tracking.pin, cfg) : `v${version}`);
  const repo = argv['--repo'] || process.env.GITHUB_REPOSITORY || repoFromRemote();
  const dryRun = argv['--dry-run'] === true || argv['--dry-run'] === 'true';
  const token = ghToken();

  const makePlan = (list) => (mode === 'tracks'
    ? selectTrackReleasesToPrune(list, { currentTag, cfg })
    : selectReleasesToPrune(list, { keep, currentTag }));

  const isClean = (allList, planAfter) => {
    const afterPublished = allList.filter((r) => r && r.draft !== true);
    if (mode === 'latest') return afterPublished.length <= keep && planAfter.prune.length === 0;
    const perTrackOk = trackIds.every((tid) => afterPublished.filter((r) => trackOfReleaseTag(r.tag_name, cfg) === tid).length <= 1);
    const allTracked = afterPublished.every((r) => trackOfReleaseTag(r.tag_name, cfg) !== null);
    return perTrackOk && allTracked && afterPublished.length <= trackIds.length && planAfter.prune.length === 0;
  };

  let plan = makePlan(await listAllReleases(token, repo));
  log(`mode=${mode}, published releases before prune: ${plan.publishedCountBefore} (drafts excluded)`);
  log(`keeping (${plan.keep.length}): ${plan.keep.join(', ') || '(none)'}`);

  if (dryRun) {
    for (const p of plan.prune) log(`[dry-run] would delete release ${p.tag_name} (id=${p.id}) — git tag left untouched`);
    if (plan.prune.length === 0) log('[dry-run] nothing to prune');
    return { ok: true, dryRun: true, mode, ...plan };
  }

  for (let pass = 1; pass <= 2; pass += 1) {
    for (const p of plan.prune) {
      const deleted = await deleteRelease(token, repo, p.id);
      log(`${deleted ? 'deleted' : 'already absent'} old release ${p.tag_name} (id=${p.id})`);
    }
    const afterAll = await listAllReleases(token, repo);
    const planAfter = makePlan(afterAll);
    if (isClean(afterAll, planAfter)) {
      const remaining = afterAll.filter((r) => r && r.draft !== true).length;
      log(`verified: published releases now ${remaining} (mode=${mode}): ${planAfter.keep.join(', ') || '(none)'} (git tags untouched)`);
      return {
        ok: true,
        dryRun: false,
        mode,
        keep: planAfter.keep,
        remainingCount: remaining,
        prunedCount: Math.max(0, plan.publishedCountBefore - remaining),
      };
    }
    plan = planAfter;
    log(`pass ${pass}: release set not yet clean after deletions; recomputing cleanup`);
  }
  fail(`release retention check failed: releases do not satisfy mode=${mode} policy after cleanup`);
}
