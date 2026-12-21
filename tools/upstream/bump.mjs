// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make bump REF=<tag>` or `make bump-next` — move the pin forward and re-roll the series
// against the new upstream, so patches never accumulate stale context.
import { log, readJson, writeJson } from '../lib/fsx.mjs';
import { git } from '../lib/git.mjs';
import { CONFIG, UPSTREAM_CACHE } from '../lib/paths.mjs';
import { ensureCache, readUpstream } from '../lib/upstream.mjs';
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
  const verdict = await verify({ '--ref': ref, '--fetch': false, '--report-only': true });
  if (verdict.conflicts.length) {
    log(`\n${verdict.conflicts.length} patch(es) conflict against ${ref}; the pin was NOT moved.`);
    log('resolve them the long way: `make work REF=…` is wrong here — instead:');
    log('  1. git -C .cache/upstream.git worktree add .cache/bump ' + verdict.commit);
    log('  2. apply the series with --keep-going, fix the failing hunks in that tree');
    log('  3. `make reroll` from there, then re-run make bump');
    return { ok: false, conflicts: verdict.conflicts };
  }
  if (argv['--apply']) {
    const fresh = await readJson(CONFIG.upstream);
    fresh.tracking.pin = ref;
    fresh.tracking.commit = verdict.commit;
    await writeJson(CONFIG.upstream, fresh);
    await prepare({});
    await reroll({});
    log(`pin moved to ${ref} and patches re-rolled. Review the diff, then commit.`);
  } else {
    log(`series applies cleanly against ${ref} (${verdict.exact} exact, ${verdict.drifted} needed 3-way).`);
    log('re-run with --apply to move the pin and re-roll the patch files.');
  }
  return { ok: true, ref, commit: verdict.commit };
}
