// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `node tools/cli.mjs release prune [--keep 2] [--tag vX.Y.Z] [--dry-run]` — keep only the newest
// `keep` published GitHub Releases. Runs after CI build + publish succeed so old releases do not
// accumulate. Deletes GitHub Release entries (and their release assets); git tags are deliberately
// left intact so historical commits and tag references never break. Deletion ignores HTTP 404
// (concurrent CI prune jobs may target the same old release) and verifies the remaining count.
import { spawnSync } from 'node:child_process';
import { fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';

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
  const version = (await readJson(resolveRepo('package.json'))).version;
  const keep = Number(argv['--keep'] ?? 2);
  if (!Number.isInteger(keep) || keep < 1) fail(`--keep must be a positive integer, got ${argv['--keep']}`);
  const currentTag = argv['--tag'] || `v${version}`;
  const repo = argv['--repo'] || process.env.GITHUB_REPOSITORY || repoFromRemote();
  const dryRun = argv['--dry-run'] === true || argv['--dry-run'] === 'true';
  const token = ghToken();

  let plan = selectReleasesToPrune(await listAllReleases(token, repo), { keep, currentTag });
  log(`published releases before prune: ${plan.publishedCountBefore} (drafts excluded)`);
  log(`keeping (${plan.keep.length}): ${plan.keep.join(', ') || '(none)'}`);

  if (dryRun) {
    for (const p of plan.prune) log(`[dry-run] would delete release ${p.tag_name} (id=${p.id}) — git tag left untouched`);
    if (plan.prune.length === 0) log('[dry-run] nothing to prune');
    return { ok: true, dryRun: true, ...plan };
  }

  for (let pass = 1; pass <= 2; pass += 1) {
    for (const p of plan.prune) {
      const deleted = await deleteRelease(token, repo, p.id);
      log(`${deleted ? 'deleted' : 'already absent'} old release ${p.tag_name} (id=${p.id})`);
    }
    const afterAll = await listAllReleases(token, repo);
    const afterPublished = afterAll.filter((r) => r && r.draft !== true);
    plan = selectReleasesToPrune(afterAll, { keep, currentTag });
    if (afterPublished.length <= keep && plan.prune.length === 0) {
      log(`verified: published releases now ${afterPublished.length} (limit ${keep}): ${afterPublished.map((r) => r.tag_name).join(', ')} (git tags untouched)`);
      return {
        ok: true,
        dryRun: false,
        keep: plan.keep,
        remainingCount: afterPublished.length,
        prunedCount: Math.max(0, plan.publishedCountBefore - afterPublished.length),
      };
    }
    log(`pass ${pass}: still ${afterPublished.length} published releases after deletions; recomputing cleanup`);
  }
  fail(`release count check failed: more than ${keep} published releases remain after cleanup`);
}
