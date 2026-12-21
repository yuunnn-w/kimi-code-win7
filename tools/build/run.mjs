// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make build [app|dist|kit|install]` — run a recipe from config/build.json.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';

/** The pair of versions every artifact is identified by. */
async function buildVersions() {
  const self = (await readJson(resolveRepo('package.json'))).version;
  const pin = (await readJson(resolveRepo('upstream.json'))).tracking.pin;
  const upstream = pin.replace(/^kimi-code(-desktop)?@/, '').replace(/-/g, '.');
  return { self, upstream };
}

/**
 * A step may name another recipe instead of a command (`{"uses": "kit"}`). Recipes stay readable
 * when one has to stand on its own: `work prepare` re-rolls the tree, so node_modules is gone
 * afterwards and a build that assumes it fails in an upstream script with ERR_MODULE_NOT_FOUND.
 * Inlining the install recipe makes that impossible to hit, and pnpm no-ops when nothing changed.
 */
export function expandSteps(config, name, seen = []) {
  const recipe = config.recipes[name];
  if (!recipe) {
    fail(`unknown build recipe "${name}" (have: ${Object.keys(config.recipes).join(', ')})`);
  }
  if (seen.includes(name)) {
    fail(`build recipe cycle: ${[...seen, name].join(' -> ')}`);
  }
  const steps = [];
  for (const step of recipe) {
    if (step.uses) steps.push(...expandSteps(config, step.uses, [...seen, name]));
    else steps.push(step);
  }
  return steps;
}

export async function run(argv) {
  const config = await readJson(resolveRepo('config', 'build.json'));
  const name = argv._?.[0] ?? 'app';
  const recipe = expandSteps(config, name, []);
  const versions = await buildVersions();
  log(`recipe ${name}: ${recipe.length} step(s)`);
  log(`build identity: kimi-code-win7 ${versions.self} + upstream ${versions.upstream}`);
  for (const step of recipe) {
    const cwd = path.resolve(resolveRepo('.'), step.cwd);
    const env = {
      ...process.env,
      ...config.env,
      // absolute so upstream's build scripts never have to guess where our tree sits relative to theirs
      KIMI_WIN7_KIT_DIR: resolveRepo('compat', 'out'),
      KIMI_WIN7_ROOT: resolveRepo('.'),
      KIMI_CM_VERSION: versions.self,
      KIMI_UPSTREAM_VERSION: versions.upstream,
      ...(step.env ?? {}),
    };
    if (argv['--dry-run']) {
      log(`  (dry-run) [${step.cwd}] ${step.cmd.join(' ')}`);
      continue;
    }
    log(`\n--- [${step.cwd}] ${step.cmd.join(' ')}`);
    const r = spawnSync(step.cmd[0], step.cmd.slice(1), { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.error) fail(`step failed to start: ${r.error.message}`);
    if (r.status !== 0) fail(`step exited with ${r.status}: ${step.cmd.join(' ')}\n${step.hint ?? ''}`);
  }
  return { ok: true, recipe: name };
}
