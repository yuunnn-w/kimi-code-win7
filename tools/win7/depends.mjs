// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make gate` — the authoritative Windows 7 check: YY.Depends.Analyzer over every shipped PE with
// /Target:6.1.7600. An empty report means nothing is missing; any row is a release blocker.
// This is deliberately separate from tools/win7/imports.mjs (our own pre-flight): that one finds
// problems before a build, this one proves the build.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { exists, fail, log, resolveRepo } from '../lib/fsx.mjs';
import { ASSETS_DIR, REPORTS_DIR, VENDOR_DIR } from '../lib/paths.mjs';

const ANALYZER_CANDIDATES = [
  process.env.KIMI_DEPENDS_ANALYZER,
  path.join(VENDOR_DIR, 'yy-thunks', 'YY.Depends.Analyzer.exe'),
  path.join(ASSETS_DIR, 'win7', 'YY.Depends.Analyzer.exe'),
].filter(Boolean);

export function findAnalyzer() {
  return ANALYZER_CANDIDATES.find((c) => fs.existsSync(c)) ?? null;
}

async function walk(dir, depth = 0, out = []) {
  if (depth > 6) return out;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, depth + 1, out);
    else if (/\.(exe|dll|node)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

export async function run(argv) {
  const ANALYZER = findAnalyzer();
  if (!ANALYZER) {
    log('no YY.Depends.Analyzer found — run `make vendor`.');
    log('falling back to our own import scan, which cannot replace the real check.');
    const { run: imports } = await import('./imports.mjs');
    const report = await imports({ ...argv, '--report-only': true });
    return { ok: false, verified: false, unhandled: report.unhandled.length };
  }
  const dir = argv['--dir'] ?? argv._?.[0] ?? resolveRepo('dist', 'win-unpacked');
  if (!(await exists(dir))) fail(`nothing to check under ${dir}`);
  const files = await walk(dir);
  const results = [];
  for (const file of files) {
    const r = spawnSync(ANALYZER, [file, '/Target:6.1.7600', '/IgnoreReady'], { stdio: 'pipe', encoding: 'utf8' });
    const reportPath = `${file}.md`;
    let rows = [];
    if (await exists(reportPath)) {
      const md = await readFile(reportPath, 'utf8');
      rows = md
        .split(/\r?\n/)
        .filter((line) => line.startsWith('|') && !/^\|\s*-+/.test(line) && !/API|名称|Name/i.test(line))
        .slice(0, 40);
      await mkdir(path.join(REPORTS_DIR, 'analyzer'), { recursive: true });
      await writeFile(path.join(REPORTS_DIR, 'analyzer', `${path.basename(file)}.md`), md);
    }
    results.push({ file: path.relative(resolveRepo('.'), file).replace(/\\/g, '/'), rows, exit: r.status });
    log(`${rows.length === 0 ? 'PASS' : 'FAIL'}  ${results.at(-1).file}${rows.length ? `  (${rows.length} missing entries)` : ''}`);
    for (const row of rows.slice(0, 8)) log(`        ${row}`);
  }
  const failed = results.filter((x) => x.rows.length > 0);
  await mkdir(REPORTS_DIR, { recursive: true });
  await writeFile(path.join(REPORTS_DIR, 'win7-depends.json'), `${JSON.stringify({ dir: dir.replace(/\\/g, '/'), checked: results.length, failed }, null, 2)}\n`);
  log(`depends: ${results.length} binary(ies), ${failed.length} failing`);
  if (failed.length) fail(`${failed.length} binary(ies) are not Win7-clean`);
  return { ok: true, checked: results.length };
}
