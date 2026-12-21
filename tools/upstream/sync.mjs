// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make sync` — fetch the pinned upstream ref into .cache/upstream.git and record provenance.
import { log, readJson, writeJson } from '../lib/fsx.mjs';
import { CONFIG } from '../lib/paths.mjs';
import { fetchRef, ensureCache, readUpstream, resolveFetched, writeSyncReport } from '../lib/upstream.mjs';
import { git } from '../lib/git.mjs';

export async function run(argv) {
  const doc = await readUpstream();
  const ref = argv['--ref'] ?? doc.tracking.pin;
  const cache = await ensureCache(doc.repository);
  log(`fetching ${ref} from ${doc.repository}`);
  const commit = await fetchRef(cache, ref, { depth: Number(argv['--depth'] ?? 1) });
  const tagSha = resolveFetched(cache, ref);
  if (argv['--commit'] && commit !== String(argv['--commit'])) {
    throw new Error(`pinned commit mismatch: ${ref} resolves to ${commit}, upstream.json says ${argv['--commit']}`);
  }
  const subject = git(['log', '-1', '--format=%s', commit], { cwd: cache }).stdout.trim();
  const date = git(['log', '-1', '--format=%cI', commit], { cwd: cache }).stdout.trim();
  if (argv['--write']) {
    const fresh = await readJson(CONFIG.upstream);
    fresh.tracking.pin = ref;
    fresh.tracking.commit = commit;
    await writeJson(CONFIG.upstream, fresh);
    log(`upstream.json pinned to ${commit.slice(0, 7)}`);
  }
  await writeSyncReport({
    repository: doc.repository,
    ref,
    commit,
    tagSha,
    subject,
    upstreamDate: date,
    cache: '.cache/upstream.git',
  });
  log(`resolved ${ref} -> ${commit.slice(0, 7)} "${subject}"`);
  return { ok: true, ref, commit };
}
