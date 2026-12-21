// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make check` — the gate CI runs. Cheap, offline after `make sync`:
// patch contract → overlay rules → series applies to the pin → stub surfaces → audits unchanged.
import { fail, log } from './lib/fsx.mjs';
import { run as lint } from './patch/lint.mjs';
import { run as checkOverlay } from './overlay/check.mjs';
import { run as verify } from './patch/verify.mjs';
import { run as audit } from './audit/surface.mjs';
import { run as checkStubs } from './edition/check-stubs.mjs';
import { run as checkSymbols } from './win7/symbols.mjs';

export async function run(argv) {
  const steps = [];
  const step = async (name, fn, args = {}) => {
    log(`\n=== ${name} ===`);
    const result = await fn(args);
    steps.push({ name, ok: result?.ok !== false });
    return result;
  };
  await step('patch contract', lint);
  await step('overlay rules', checkOverlay);
  await step('series applies to pin', verify, { '--fetch': false, '--report-only': true });
  await step('stub surfaces match upstream', checkStubs);
  await step('win7 table matches the real export dumps', checkSymbols);
  if (!argv['--fast']) {
    await step('commercial surface unchanged', audit, { '--edition': true, '--report-only': true });
    await step('win7 surface unchanged', audit, { '--win7': true, '--report-only': true });
  }
  const bad = steps.filter((s) => !s.ok);
  log(`\ncheck: ${steps.length - bad.length}/${steps.length} steps passed`);
  if (bad.length) fail(`failing: ${bad.map((b) => b.name).join(', ')}`);
  return { ok: true, steps };
}
