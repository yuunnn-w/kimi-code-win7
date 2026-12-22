// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Loads and validates config/win7-missing.json — the table that ties three things together:
// what the binaries import, what our compat kit implements, and what docs/win7-compat.md explains.
import { fail, readJson } from './fsx.mjs';
import { CONFIG } from './paths.mjs';

const STRATEGIES = new Set(['forward', 'fallback', 'emulate', 'fail-open', 'present']);
const KITS = new Set(['win7fixups', 'apiset', 'none']);
const CONFIDENCE = new Set(['verified', 'assumed']);

export async function loadWin7Table() {
  const table = await readJson(CONFIG.win7Missing);
  const seen = new Set();
  for (const fn of table.functions) {
    const where = `config/win7-missing.json: ${fn.name}`;
    if (!fn.name) fail(`${where}: entry without a name`);
    if (seen.has(fn.name)) fail(`${where}: duplicate row`);
    seen.add(fn.name);
    if (!fn.host) fail(`${where}: missing "host" (which DLL imports it on Win7)`);
    if (!STRATEGIES.has(fn.strategy)) fail(`${where}: strategy must be one of ${[...STRATEGIES].join(' | ')}`);
    if (!KITS.has(fn.kit)) fail(`${where}: kit must be one of ${[...KITS].join(' | ')}`);
    if (!CONFIDENCE.has(fn.confidence)) fail(`${where}: confidence must be verified | assumed`);
    if (fn.kit === 'apiset' && !fn.set) fail(`${where}: kit=apiset requires "set" (the api-set DLL the name belongs to)`);
    if (fn.strategy === 'present' && fn.kit !== 'none') fail(`${where}: a symbol Win7 already has must not be in a kit`);
  }
  for (const set of table.apiSetsNotOnWin7) {
    if (!set.name || !set.kit) fail(`config/win7-missing.json: api-set row without name/kit`);
    if (!/^api-ms-win-|^ext-ms-win-/.test(set.name)) fail(`config/win7-missing.json: ${set.name} is not an api-set name`);
  }
  for (const dll of table.dllsNotOnWin7 ?? []) {
    if (!/\.dll$/.test(dll.name)) fail(`config/win7-missing.json: dllsNotOnWin7 entry ${dll.name} must name a .dll`);
    if (!CONFIDENCE.has(dll.confidence)) fail(`config/win7-missing.json: ${dll.name} needs confidence verified|assumed`);
  }
  for (const r of table.semanticRedirects ?? []) {
    if (!r.name || !r.host || r.kit !== 'win7fixups') fail('config/win7-missing.json: semanticRedirects entries require name, host and kit="win7fixups"');
    if (r.confidence && !CONFIDENCE.has(r.confidence)) fail(`config/win7-missing.json: semanticRedirects ${r.name} confidence must be verified|assumed`);
  }
  return table;
}

/** Symbols the kit claims to implement, for the cross-check against compat/src. */
export function implementedBy(table, kit) {
  return table.functions.filter((f) => f.kit === kit).map((f) => f.name);
}
