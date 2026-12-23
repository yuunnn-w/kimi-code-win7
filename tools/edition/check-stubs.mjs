// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Stub-surface contract: an alias may replace a module only if the replacement exports every
// name the original exported. app-core re-exports these files through a barrel, so a missing
// export is a build break far from the cause; catching it here turns it into a line number.
import { fail, log, readJson, readText } from '../lib/fsx.mjs';
import { OVERLAY_DIR, WORK_DIR } from '../lib/paths.mjs';
import { activeReplacementRules } from '../../overlay/companion/build/index.mjs';
import path from 'node:path';

const EXPORT_RE = /^\s*export\s+(?:async\s+)?(?:function|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm;
const BARREL_RE = /^\s*export\s*\{([^}]*)\}/gm;

function exportedNames(text) {
  const names = new Set();
  for (const m of text.matchAll(EXPORT_RE)) names.add(m[1]);
  for (const m of text.matchAll(BARREL_RE)) {
    for (const part of m[1].split(',')) {
      const token = part.trim();
      if (!token) continue;
      const as = /as\s+([A-Za-z_$][\w$]*)$/.exec(token);
      names.add(as ? as[1] : token.replace(/^type\s+/, '').trim());
    }
  }
  names.delete('*');
  return names;
}

export async function run() {
  const aliases = await readJson(path.join(OVERLAY_DIR, 'companion', 'build', 'aliases.json'));
  let problems = 0;
  const activeRules = activeReplacementRules(aliases.replacements, WORK_DIR);
  for (const rule of aliases.replacements ?? []) {
    if (rule.optional && !activeRules.some((r) => r.upstreamPath === rule.upstreamPath)) {
      log(`optional alias skipped on this upstream pin (file absent): ${rule.upstreamPath}`);
    }
  }
  for (const rule of activeRules) {
    const originalPath = path.join(WORK_DIR, rule.upstreamPath);
    const stubPath = path.resolve(OVERLAY_DIR, 'companion', 'build', rule.target);
    let original;
    let stub;
    try {
      original = await readText(originalPath);
    } catch {
      log(`STUB CHECK ${rule.upstreamPath}: the upstream file no longer exists — the alias rule is stale (remove it or point it at the new path)`);
      problems += 1;
      continue;
    }
    try {
      stub = await readText(stubPath);
    } catch {
      log(`STUB CHECK ${rule.target}: missing`);
      problems += 1;
      continue;
    }
    const want = exportedNames(original);
    const have = exportedNames(stub);
    const missing = [...want].filter((n) => !have.has(n));
    const extra = [...have].filter((n) => !want.has(n));
    if (missing.length) {
      log(`STUB CHECK ${rule.upstreamPath} → ${rule.target}: the stub does not export ${missing.join(', ')}`);
      problems += 1;
    }
    if (extra.length) log(`note: ${rule.target} exports names the original does not: ${extra.join(', ')}`);
    if (!missing.length) log(`stub surface ok: ${rule.target} covers ${want.size} export(s) of ${rule.upstreamPath}`);
  }
  if (problems) fail(`${problems} alias rule(s) no longer match the upstream surface`);
  log(`check-stubs: ${activeRules.length} rule(s) verified`);
  return { ok: true, problems };
}
