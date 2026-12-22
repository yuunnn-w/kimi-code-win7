// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `git-upstream-sync` gate, same two rules as tools/ci/upstream-gate.mjs:
//   1. run only when git-for-windows/git has published a newer tag than modules/git-for-windows-win7 pins;
//   2. do not re-run a failing workflow when this repository has not gained a commit since that failure.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { readJson, resolveRepo } from '../lib/fsx.mjs';
import { parseGitTag, compareGitTags, decideGit } from './git-tag.mjs';
export { parseGitTag, compareGitTags, decideGit } from './git-tag.mjs';
export { decideGit as decide };

export async function newestGitTag(repository, pattern = 'v*.windows.*') {
  const r = spawnSync('git', ['ls-remote', '--tags', '--refs', repository, pattern], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  if (r.status !== 0) throw new Error(`git ls-remote failed: ${(r.stderr || '').slice(0, 200)}`);
  const tags = r.stdout
    .split('\n')
    .map((line) => (line.split('\t')[1] ?? '').replace('refs/tags/', '').trim())
    .filter((t) => parseGitTag(t) !== null);
  if (!tags.length) throw new Error(`no git-for-windows tags matching ${pattern}`);
  return tags.sort(compareGitTags).at(-1);
}

/**
 * Pick the most recent run that actually executed the build job.
 * When the gate skips `build-and-release`, GitHub still records the workflow run's conclusion as
 * "success" (a skipped job does not fail a run) — treating that as a success would alternate
 * fail -> skip -> fail every hour instead of staying paused until a new commit lands.
 * Pure over its inputs so tests can feed runs and job lists directly.
 */
export function pickRelevantPriorRun(runs, jobsByRunId) {
  const completed = (runs ?? []).filter((r) => r.status === 'completed');
  for (const run of completed) {
    const jobs = jobsByRunId[run.id] ?? [];
    const buildJob = jobs.find((j) => j.name === 'build-and-release' || String(j.name).startsWith('build-and-release'));
    if (!buildJob || buildJob.conclusion === 'skipped') continue;
    return { conclusion: buildJob.conclusion, headSha: run.head_sha, createdAt: run.created_at };
  }
  return null;
}

async function apiGet(url, token) {
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'kimi-code-win7-git-gate' },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${url}`);
  return res.json();
}

export async function previousGitRun(githubRepo, workflowFile, token) {
  if (!token || !githubRepo) return null;
  const base = `https://api.github.com/repos/${githubRepo}`;
  const body = await apiGet(`${base}/actions/workflows/${encodeURIComponent(workflowFile)}/runs?per_page=15&status=completed`, token);
  const completed = (body.workflow_runs ?? []).filter((r) => r.status === 'completed');
  for (const run of completed) {
    const jobsBody = await apiGet(`${base}/actions/runs/${run.id}/jobs?per_page=50`, token);
    const found = pickRelevantPriorRun([run], { [run.id]: jobsBody.jobs ?? [] });
    if (found) return found;
  }
  return null;
}

export async function runGate({ headSha, workflowFile = 'git-upstream-sync.yml' } = {}) {
  const cfg = await readJson(resolveRepo('modules', 'git-for-windows-win7', 'config.json'));
  const pin = cfg.upstream.tag;
  const newest = await newestGitTag(cfg.upstream.repository);
  const previous = await previousGitRun(process.env.GITHUB_REPOSITORY, workflowFile, process.env.GITHUB_TOKEN || process.env.GH_TOKEN);
  const decision = decideGit({ newest, pin, headSha, previous });
  return { ...decision, newest, pin };
}

async function main() {
  process.env.NODE_USE_ENV_PROXY ??= '1';
  const headSha = process.env.GIT_SHA || process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const result = await runGate({ headSha });
  console.log(`git gate: ${result.reason} pin=${result.pin} newest=${result.newest}`);
  const pairs = {
    run: result.run ? 'true' : 'false',
    git_tag: result.newest,
    current_pin: result.pin,
    reason: result.reason,
  };
  if (process.env.GITHUB_OUTPUT) {
    writeFileSync(process.env.GITHUB_OUTPUT, Object.entries(pairs).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', 'utf8');
  } else {
    console.log(JSON.stringify(pairs, null, 2));
  }
  return result;
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith('git-upstream-gate')) {
  main().catch((error) => {
    console.error(`git gate error: ${error.message}`);
    const line = 'run=false\ngit_tag=\ncurrent_pin=\nreason=gate-error\n';
    if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, line, { encoding: 'utf8', flag: 'a' });
  });
}
