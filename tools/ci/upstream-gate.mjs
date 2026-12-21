// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `upstream-sync` gate. Two rules, exactly as specified:
//   1. run only when upstream has published something new (a newer desktop tag than our pin);
//   2. do not re-run a failing pipeline when our repository has not changed since that failure.
//
// Rule 2 is what stops a broken series from being retried on every schedule while nobody is acting
// on it; the failure is a signal, not noise. Any commit to this repo re-arms the job.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { resolveRepo } from '../lib/fsx.mjs';
import { readUpstream } from '../lib/upstream.mjs';
import { compareTags } from '../upstream/bump.mjs';

const GITHUB_OUTPUT = process.env.GITHUB_OUTPUT;

function out(pairs) {
  if (!GITHUB_OUTPUT) {
    console.log(JSON.stringify(pairs, null, 2));
    return;
  }
  writeFileSync(GITHUB_OUTPUT, Object.entries(pairs).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', 'utf8');
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  return r;
}

/** Newest upstream tag matching the tracking pattern, via plain git (no API token needed). */
export function newestUpstreamTag(repository, pattern) {
  const r = run('git', ['ls-remote', '--tags', '--refs', repository, pattern], { maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ls-remote failed: ${r.stderr}`);
  const tags = r.stdout
    .split('\n')
    .map((line) => (line.split('\t')[1] ?? '').replace('refs/tags/', '').trim())
    .filter(Boolean);
  if (!tags.length) throw new Error(`no upstream tags match ${pattern}`);
  return tags.sort(compareTags).at(-1);
}

/**
 * The previous completed run of this workflow: its conclusion and the commit it ran on.
 * Uses GitHub's API through `gh` when available, and falls back to the REST endpoint with
 * GITHUB_TOKEN so the logic can be exercised locally too.
 */
export async function previousRun(repository, workflowFile) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return null;
  const url = `https://api.github.com/repos/${repository}/actions/workflows/${encodeURIComponent(workflowFile)}/runs?per_page=5`;
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'kimi-code-win7-ci-gate' } });
  if (!res.ok) throw new Error(`GitHub API ${res.status} while reading workflow runs`);
  const body = await res.json();
  const prior = (body.workflow_runs ?? []).filter((r) => r.status === 'completed' && r.name !== undefined);
  return prior.length ? { conclusion: prior[0].conclusion, headSha: prior[0].head_sha, createdAt: prior[0].created_at } : null;
}

/**
 * The decision, as data: given what upstream has, what we pin, and what the last run did.
 * Kept separate from the I/O so the two rules can be tested directly.
 */
export function decide({ newest, pin, headSha, previous }) {
  const ahead = compareTags(newest, pin) > 0;
  if (!ahead) return { run: false, reason: 'no-new-upstream-release', detail: { pin, newest } };
  if (previous && previous.conclusion !== 'success' && previous.headSha === headSha) {
    return {
      run: false,
      reason: 'previous-run-failed-and-repo-unchanged',
      detail: { previousConclusion: previous.conclusion, previousRunHead: previous.headSha, headSha },
    };
  }
  return { run: true, reason: 'new-upstream-release-available', detail: { pin, newest } };
}

export async function run_({ headSha, workflowFile }) {
  const doc = await readUpstream();
  const repository = process.env.GITHUB_REPOSITORY;
  const newest = newestUpstreamTag(doc.repository, doc.tracking.refPattern);
  const previous = repository && workflowFile ? await previousRun(repository, workflowFile) : null;
  const decision = decide({ newest, pin: doc.tracking.pin, headSha, previous });
  return { ...decision, newest, pin: doc.tracking.pin };
}

async function main() {
  const headSha = process.env.GIT_SHA ?? run('git', ['rev-parse', 'HEAD'], { cwd: resolveRepo('.') }).stdout.trim();
  const workflowFile = process.env.WORKFLOW_NAME ?? 'upstream-sync.yml';
  const result = await run_({ headSha, workflowFile });
  console.log(`gate: ${result.reason}${result.detail?.previousConclusion ? ` (last ${result.detail.previousConclusion} on ${String(result.detail.previousRunHead).slice(0, 7)})` : ''} pin=${result.pin} newest=${result.newest}`);
  out({
    run: result.run ? 'true' : 'false',
    upstream_tag: result.newest,
    current_pin: result.pin,
    reason: result.reason,
  });
  return result;
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith('upstream-gate')) {
  main().catch((error) => {
    console.error(`gate error: ${error.message}`);
    out({ run: 'true', upstream_tag: '', current_pin: '', reason: 'gate-failed-open' });
  });
}
