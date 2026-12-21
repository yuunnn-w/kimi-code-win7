// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Upstream access: a shallow bare clone under .cache/ plus disposable work trees.
// The pin lives in upstream.json; nothing from upstream is ever committed into this repo.
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fail, readJson, timestamp, writeJson } from './fsx.mjs';
import { git, gitOk } from './git.mjs';
import { CONFIG, UPSTREAM_CACHE } from './paths.mjs';

export async function readUpstream() {
  const doc = await readJson(CONFIG.upstream);
  if (!doc?.tracking?.pin) fail('upstream.json is missing tracking.pin');
  return doc;
}

export async function ensureCache(url) {
  await mkdir(path.dirname(UPSTREAM_CACHE), { recursive: true });
  if (!gitOk(UPSTREAM_CACHE)) {
    git(['init', '--bare', '--quiet', UPSTREAM_CACHE]);
    git(['remote', 'add', 'origin', url], { cwd: UPSTREAM_CACHE });
  } else {
    const current = git(['remote', 'get-url', 'origin'], { cwd: UPSTREAM_CACHE }).stdout.trim();
    if (current !== url) git(['remote', 'set-url', 'origin', url], { cwd: UPSTREAM_CACHE });
  }
  return UPSTREAM_CACHE;
}

/** Local ref that mirrors the pinned upstream tag inside .cache/upstream.git. */
export function pinRef(ref) {
  return `refs/cm-pin/${ref.replace(/[^A-Za-z0-9._-]/g, '_')}`;
}

/** Fetch one ref shallowly into a local ref. Returns the resolved commit sha. */
export async function fetchRef(cache, ref, { depth = 1, tags = false } = {}) {
  const args = ['fetch', '--progress', `--depth=${depth}`];
  if (!tags) args.push('--no-tags');
  args.push('origin', `${ref}:${pinRef(ref)}`);
  const result = git(args, { cwd: cache, allowFail: true });
  if (result.status !== 0) fail(`cannot fetch ${ref} from upstream:\n${result.stderr || result.stdout}`);
  return resolveCommit(cache, pinRef(ref));
}

export function resolveCommit(cache, ref) {
  const sha = git(['rev-list', '-n', '1', ref], { cwd: cache }).stdout.trim();
  if (!sha) fail(`ref ${ref} did not resolve to a commit`);
  return sha;
}

/** Resolve a tag name that was fetched earlier (it lives under refs/cm-pin/ locally). */
export function resolveFetched(cache, ref) {
  const local = git(['rev-list', '-n', '1', pinRef(ref)], { cwd: cache, allowFail: true });
  if (local.status === 0 && local.stdout.trim()) return local.stdout.trim();
  const direct = git(['rev-list', '-n', '1', ref], { cwd: cache, allowFail: true });
  if (direct.status === 0 && direct.stdout.trim()) return direct.stdout.trim();
  fail(`${ref} is not available in .cache/upstream.git — run \`make sync\``);
}

/** Delete and re-create a detached work tree at `commit`, on branch `branch`. */
export async function createWorktree(cache, workDir, commit, branch) {
  await removeWorktree(cache, workDir);
  await mkdir(path.dirname(workDir), { recursive: true });
  // Upstream's testkit corpus contains paths well past 260 characters; without this the
  // checkout fails on Windows with "Filename too long". Not a problem on the build host
  // (Win10/11 + longpaths), but a real finding to keep out of the shipped app: docs/win7-compat.md.
  if (process.platform === 'win32') git(['config', 'core.longpaths', 'true'], { cwd: cache });
  git(['worktree', 'add', '--force', '-B', branch, workDir, commit], { cwd: cache });
  // Keep line endings identical to the patch files regardless of the host's git config.
  git(['config', 'core.autocrlf', 'false'], { cwd: workDir });
  // Patch files are generated artifacts: keep one stable identity in them instead of leaking the
  // machine's git config into every reroll.
  git(['config', 'user.name', 'kimi-code-win7 patchset'], { cwd: workDir });
  git(['config', 'user.email', 'patchset@kimi-code-win7.invalid'], { cwd: workDir });
  git(['config', 'core.safecrlf', 'false'], { cwd: workDir });
  return workDir;
}

export async function removeWorktree(cache, workDir) {
  git(['worktree', 'remove', '--force', workDir], { cwd: cache, allowFail: true });
  await rm(workDir, { recursive: true, force: true });
  git(['worktree', 'prune'], { cwd: cache, allowFail: true });
}

export async function writeSyncReport(record) {
  await writeJson(CONFIG.reports.sync, { ...record, generatedAt: timestamp() });
}
