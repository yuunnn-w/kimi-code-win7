// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make audit` — inventory scan + drift diff against a committed baseline.
//   node tools/cli.mjs audit --edition        scan commercial surfaces
//   node tools/cli.mjs audit --win7           scan Windows 7 risk surfaces
//   node tools/cli.mjs audit --edition --update-baseline
// Exit code is non-zero when new files matched a signal, i.e. upstream added a surface we
// have not decided on yet. That is the tripwire that keeps this project from rotting.
import { exists, fail, log, readJson, writeJson } from '../lib/fsx.mjs';
import { CONFIG, WORK_DIR } from '../lib/paths.mjs';
import { diffAgainstBaseline, scanSignals } from '../lib/scanner.mjs';
import { git, shortSha } from '../lib/git.mjs';
import { readUpstream } from '../lib/upstream.mjs';

export async function run(argv) {
  const kind = argv['--win7'] ? 'win7' : 'edition';
  const configPath = kind === 'win7' ? CONFIG.auditWin7Surface : CONFIG.auditEditionSurface;
  const reportPath = kind === 'win7' ? CONFIG.reports.win7Surface : CONFIG.reports.editionSurface;
  const baselinePath = kind === 'win7' ? CONFIG.reports.baselineWin7Surface : CONFIG.reports.baselineEditionSurface;

  if (!(await exists(WORK_DIR))) fail('no work tree — run `make work` first');
  const config = await readJson(configPath);
  const doc = await readUpstream();
  const head = git(['rev-parse', 'HEAD'], { cwd: WORK_DIR }).stdout.trim();

  const signals = await scanSignals({ root: WORK_DIR, config });
  const report = {
    kind,
    upstreamRef: doc.tracking.pin,
    upstreamCommit: doc.tracking.commit,
    treeCommit: shortSha(head),
    generatedBy: `tools/audit/surface.mjs --${kind}`,
    totals: { signals: signals.length, files: new Set(signals.flatMap((s) => s.files.map((f) => f.file))).size, hits: signals.reduce((n, s) => n + s.hits, 0) },
    signals,
  };
  await writeJson(reportPath, report);

  log(`${kind}: ${report.totals.signals} signals, ${report.totals.files} files, ${report.totals.hits} hits → ${reportPath.replace(process.cwd() + '/', '')}`);
  for (const s of signals) {
    log(`  ${String(s.hits).padStart(5)}  ${s.fileCount.toString().padStart(3)}f  ${s.id} (${s.decision}) — ${s.title}`);
  }

  let diff = null;
  if (await exists(baselinePath)) {
    const baseline = await readJson(baselinePath);
    diff = diffAgainstBaseline(baseline, signals);
    const newFiles = diff.changed.flatMap((c) => c.addedFiles);
    if (diff.added.length) log(`\nnew signals configured: ${diff.added.map((a) => a.id).join(', ')}`);
    if (diff.removed.length) log(`signals no longer matching anything: ${diff.removed.map((r) => r.id).join(', ')}`);
    if (newFiles.length) {
      log(`\nupstream added ${newFiles.length} file(s) on surfaces we already track:`);
      for (const c of diff.changed.filter((x) => x.addedFiles.length)) {
        log(`  ${c.id}: ${c.hitsBefore} → ${c.hitsAfter} hits`);
        for (const f of c.addedFiles.slice(0, 12)) log(`    + ${f}`);
      }
      if (!argv['--update-baseline'] && !argv['--report-only']) fail('audit found new commercial/win7 surfaces — decide, then --update-baseline');
    } else if (diff.changed.length) {
      log(`\nhit counts moved on ${diff.changed.length} signal(s), no new files`);
    } else {
      log('\nno new surfaces since baseline');
    }
  } else {
    log(`no baseline yet at ${baselinePath} — run with --update-baseline to create one`);
  }

  if (argv['--update-baseline']) {
    await writeJson(baselinePath, { kind, upstreamCommit: doc.tracking.commit, signals });
    log(`baseline updated: ${baselinePath}`);
  }
  return { ok: true, kind, report, diff };
}
