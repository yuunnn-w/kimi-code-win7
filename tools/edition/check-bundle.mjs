// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make check-bundle` — prove the edition was applied to a real build, not just to the config.
//
// The edition plugin writes a substitution report while bundling (dist/edition-applied.json):
// which upstream module was replaced, through which import, in which build. This tool requires
// every rule in aliases.json to appear there. A rule that stopped firing — because upstream moved
// a file, changed how it is imported, or a build config stopped loading the plugin — fails here,
// instead of shipping a commercial surface nobody noticed.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { exists, fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';
import { WORK_DIR } from '../lib/paths.mjs';
import { activeReplacementRules } from '../../overlay/companion/build/index.mjs';

export async function run(argv) {
  const reportPath = argv['--report'] ? resolveRepo(argv['--report']) : resolveRepo('dist', 'edition-applied.json');
  if (!(await exists(reportPath))) {
    log(`no substitution report at ${reportPath.replace(/\\/g, '/')}`);
    log('a missing report is not a pass: build the app first (`make build app`), which writes it.');
    return { ok: false, missing: true };
  }
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  const aliases = await readJson(resolveRepo('overlay', 'companion', 'build', 'aliases.json'));
  const fired = new Map((report.substitutions ?? []).map((item) => [item.upstreamPath, item]));

  log(`edition report: id=${report.edition} substitutions=${fired.size}`);
  const missing = [];
  const expectedRules = activeReplacementRules(aliases.replacements, WORK_DIR);
  for (const rule of expectedRules) {
    const hit = fired.get(rule.upstreamPath);
    if (!hit) {
      missing.push(rule.upstreamPath);
      log(`EDITION NOT APPLIED: nothing replaced ${rule.upstreamPath} (rule "${rule.from}")`);
      continue;
    }
    log(`  replaced ${rule.upstreamPath} -> ${rule.target}${hit.requester ? ` (requested by ${hit.requester})` : ''}`);
  }
  const stale = [...fired.keys()].filter((p) => !(aliases.replacements ?? []).some((r) => r.upstreamPath === p));
  for (const orphan of stale) log(`note: the report has a substitution with no current rule: ${orphan}`);

  log(`check-bundle: ${expectedRules.length} rule(s), ${missing.length} did not fire`);
  if (missing.length && argv['--report-only'] !== true) {
    fail(`${missing.length} alias rule(s) did not apply to the built artifacts: ${missing.join(', ')}`);
  }
  return { ok: missing.length === 0, rules: expectedRules.length, missing, fired: fired.size };
}
