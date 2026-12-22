// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make bump REF=<tag>` or `make bump-next` — move the pin forward and re-roll the series
// against the new upstream, so patches never accumulate stale context.
import path from 'node:path';
import { log, readJson, writeJson } from '../lib/fsx.mjs';
import { git } from '../lib/git.mjs';
import { CACHE_DIR, CONFIG, PATCHES_DIR, UPSTREAM_CACHE } from '../lib/paths.mjs';
import { createWorktree, ensureCache, readUpstream, removeWorktree, resolveFetched } from '../lib/upstream.mjs';
import { readActiveSeries } from '../lib/patchset.mjs';
import { stageOverlay } from '../lib/series.mjs';
import { run as sync } from './sync.mjs';
import { run as verify } from '../patch/verify.mjs';
import { run as prepare } from '../work/prepare.mjs';
import { run as reroll } from '../patch/reroll.mjs';

/** Parse `kimi-code-desktop@1.8.0-canary.20261221034113-9d2c7ea` into a sortable key. */
export function tagKey(tag) {
  const m = /@(\d+)\.(\d+)\.(\d+)(?:-(canary|beta|rc)\.(\d{14}))?/.exec(tag);
  if (!m) return [0, 0, 0, 0, 0];
  const prereleaseRank = { undefined: 10, rc: 3, beta: 2, canary: 1 }[m[4]];
  return [Number(m[1]), Number(m[2]), Number(m[3]), prereleaseRank ?? 10, Number(m[5] ?? 0)];
}

export function compareTags(a, b) {
  const ka = tagKey(a);
  const kb = tagKey(b);
  for (let i = 0; i < ka.length; i += 1) if (ka[i] !== kb[i]) return ka[i] - kb[i];
  return a.localeCompare(b);
}

export async function listRemoteTags(repository, pattern) {
  await ensureCache(repository);
  const out = git(['ls-remote', '--tags', '--refs', 'origin', pattern], { cwd: UPSTREAM_CACHE });
  const tags = out.stdout
    .split('\n')
    .map((line) => line.trim().split('\t')[1])
    .filter(Boolean)
    .map((ref) => ref.replace('refs/tags/', ''));
  return tags.sort(compareTags);
}

/**
 * A patch stack is cumulative: later commits edit lines introduced by earlier commits, so testing
 * each patch alone against the base (tools/patch/verify.mjs) marks stacked `20-build` patches as
 * conflicting even when `work prepare` applies all of them cleanly in order. Gate pin moves on the
 * exact order `git am --3way` sequence that `work prepare` uses, in a throwaway worktree.
 */
export async function checkSeriesInOrder(cache, commit) {
  const dir = path.join(CACHE_DIR, 'bump-series-check');
  await createWorktree(cache, dir, commit, 'cm-bump-series-check');
  try {
    await stageOverlay(dir);
    const series = await readActiveSeries();
    const failed = [];
    for (const rel of series) {
      const r = git(['am', '--3way', '--quiet', path.join(PATCHES_DIR, rel)], { cwd: dir, allowFail: true });
      if (r.status !== 0) {
        failed.push(rel);
        git(['am', '--abort'], { cwd: dir, allowFail: true });
      }
    }
    return { seriesLength: series.length, applied: series.length - failed.length, failed };
  } finally {
    await removeWorktree(cache, dir);
  }
}

export async function run(argv) {
  const doc = await readUpstream();
  let ref = argv['--ref'];
  if (!ref && argv['--next']) {
    const tags = await listRemoteTags(doc.repository, doc.tracking.refPattern);
    const newer = tags.filter((t) => compareTags(t, doc.tracking.pin) > 0);
    if (!newer.length) {
      log(`already at the newest ${doc.tracking.channel} tag: ${doc.tracking.pin}`);
      return { ok: true, upToDate: true, ref: doc.tracking.pin };
    }
    ref = newer[newer.length - 1];
    log(`candidate: ${ref} (${newer.length - 1} newer tags skipped ahead)`);
  }
  if (!ref) {
    log('usage: make bump REF=kimi-code-desktop@…   or   make bump-next');
    return { ok: false };
  }

  await sync({ '--ref': ref });
  const cache = await ensureCache(doc.repository);
  const commit = resolveFetched(cache, ref);
  const seq = await checkSeriesInOrder(cache, commit);
  if (seq.failed.length) {
    log(`\n${seq.failed.length} patch(es) failed sequential git am --3way against ${ref} (${seq.failed.join(', ')}); the pin was NOT moved.`);
    log('apply the series with --keep-going in a worktree at ' + commit + ', resolve the failing hunks there, then re-run `make bump REF=' + ref + ' APPLY=1`.');
    return { ok: false, conflicts: seq.failed };
  }
  if (argv['--apply']) {
    const fresh = await readJson(CONFIG.upstream);
    fresh.tracking.pin = ref;
    fresh.tracking.commit = commit;
    await writeJson(CONFIG.upstream, fresh);
    await prepare({});
    await reroll({});
    await verify({ '--ref': ref, '--fetch': false, '--report-only': true });
    log(`pin moved to ${ref} and patches re-rolled. Review the diff, then commit.`);
  } else {
    log(`series applies cleanly against ${ref} (${seq.applied}/${seq.seriesLength} patches applied sequentially by git am --3way).`);
    log('re-run with --apply to move the pin and re-roll the patch files.');
  }
  return { ok: true, ref, commit };
}
