// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Build-time edition plugin. Used by both bundles (tsdown for main/preload, vite for the
// renderer), because an edition that differs between processes is worse than either choice.
//
// Two mechanisms only, on purpose:
//   defines  → one inlined constant (`__KIMI_EDITION__`), so runtime feature() is a property
//              lookup on data that is already in the bundle; no file IO, no env parsing.
//   resolveId→ replaces whole upstream modules (aliases.json). Line-level edits to upstream
//              source are the patch series' job; this file never patches code.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const here = import.meta.dirname;

export function editionDir() {
  return path.join(here, '..', 'edition');
}

export function readEdition() {
  const file = path.join(editionDir(), 'edition.json');
  if (!existsSync(file)) throw new Error(`companion/build: missing ${file}`);
  return JSON.parse(stripComments(readFileSync(file, 'utf8')));
}

export function readAliases() {
  const file = path.join(here, 'aliases.json');
  if (!existsSync(file)) return { replacements: [] };
  return JSON.parse(stripComments(readFileSync(file, 'utf8')));
}

function stripComments(text) {
  const parsed = JSON.parse(text);
  delete parsed.$comment;
  for (const entry of parsed.replacements ?? []) delete entry.$comment;
  return JSON.stringify(parsed);
}

/**
 * Define map for tsdown/vite. Mirrors the shape of upstream's own `__KIMI_*__` defines so the
 * app code keeps one idiom.
 */
export function editionDefines() {
  const edition = readEdition();
  const win7 = readWin7Plan();
  return {
    __KIMI_EDITION__: JSON.stringify(edition),
    __KIMI_WIN7__: JSON.stringify(win7),
  };
}

function readWin7Plan() {
  const file = path.join(here, '..', 'win7', 'plan.json');
  return existsSync(file) ? JSON.parse(stripComments(readFileSync(file, 'utf8'))) : { floor: null, degrade: {} };
}

export const BOOTSTRAP_FILE = 'win7-bootstrap.cjs';

/**
 * Self-contained CommonJS executed by main.cjs's `banner` BEFORE any chunk `require()`:
 * rolldown hoists `require("./…chunk")` above module body statements in CJS output, so an `import`
 * at line 1 of app/index.ts still ran its identity code AFTER ui-state/controller top-level code
 * (which reads KIMI_CODE_HOME and userData at import time). A separate file loaded from `banner`
 * has no chunk dependencies and therefore cannot be hoisted behind another chunk's top-level code.
 *
 * The ceiling comparison must match companion/win7/index.ts detectHost() (inclusive maxWindowsVersion);
 * tests/tools.test.mjs runs both against a mocked Electron app and asserts identical switches/paths.
 */
export function bootstrapSource(edition, win7Plan) {
  return [
    "'use strict';",
    "const { app } = require('electron');",
    "const { homedir, release } = require('node:os');",
    "const { join } = require('node:path');",
    `const edition = ${JSON.stringify(edition)};`,
    `const plan = ${JSON.stringify(win7Plan)};`,
    'const id = (edition && edition.identity) || {};',
    "if (id.homeDirName && !process.env['KIMI_CODE_HOME']) process.env['KIMI_CODE_HOME'] = join(homedir(), id.homeDirName);",
    'if (id.productName) app.setName(id.productName);',
    "if (id.userDataDirName) app.setPath('userData', join(app.getPath('appData'), id.userDataDirName));",
    'if (id.windowsAppId) app.setAppUserModelId(id.windowsAppId);',
    "const parseVer = (s) => { const m = /^(\\d+)\\.(\\d+)\\.(\\d+)/.exec(String(s || '')); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; };",
    'const rank = (v) => v[0] * 1e10 + v[1] * 1e6 + v[2];',
    "const cur = process.platform === 'win32' ? parseVer(release()) : null;",
    "const ceil = parseVer((plan && plan.applyWhen && plan.applyWhen.maxWindowsVersion) || '0.0.0');",
    'if (cur && ceil && rank(cur) <= rank(ceil)) {',
    '  for (const entry of (plan.commandLineSwitches || [])) {',
    "    const body = String(entry).replace(/^--/, '');",
    '    const eq = body.indexOf(\'=\');',
    '    if (eq === -1) app.commandLine.appendSwitch(body); else app.commandLine.appendSwitch(body.slice(0, eq), body.slice(eq + 1));',
    '  }',
    '}',
    '',
  ].join('\n');
}

/**
 * @param {{workspaceRoot?: string, log?: (msg: string) => void, bootstrap?: boolean}} [options]
 * @returns a Rollup/Rolldown/Vite plugin
 */
/**
 * Rules active on a given upstream tree: rules marked `optional: true` apply only when their
 * `upstreamPath` exists in that tree (so one series spans older and newer upstream pins where a
 * commercial module was introduced later). Shared by the bundler plugin, check-stubs and check-bundle.
 */
export function activeReplacementRules(rules, workspaceRoot, exists = existsSync) {
  return (rules ?? []).filter((rule) => !rule.optional || exists(path.join(workspaceRoot, rule.upstreamPath)));
}

export function editionPlugin(options = {}) {
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const log = options.log ?? (() => {});
  const aliases = readAliases();
  const activeRules = activeReplacementRules(aliases.replacements, workspaceRoot);
  const activePaths = new Set(activeRules.map((rule) => rule.upstreamPath));
  const byUpstreamPath = new Map(activeRules.map((rule) => [normalize(path.join(workspaceRoot, rule.upstreamPath)), rule]));
  /** upstreamPath -> { … } — one entry per rule that actually changed a resolution */
  const substitutions = new Map();
  const buildNames = options.build ? [options.build] : [];

  return {
    name: 'kimi-win7:edition',
    // Run before upstream's own resolvers so a replaced module never reaches the real file.
    enforce: 'pre',

    resolveId: {
      order: 'pre',
      async handler(source, importer, options) {
        if (!source || source.startsWith('\0')) return null;
        // Forward the incoming resolve options: Rollup warns when a plugin calls this.resolve with
        // its own option object, because attributes/custom resolution (node-resolve's isnull checks)
        // get lost and CJS resolution can exit early. skipSelf is the only thing we add.
        const resolved = this.resolve ? await this.resolve(source, importer, { ...(options ?? {}), skipSelf: true }) : null;
        const candidates = [];
        if (resolved?.id) candidates.push(normalize(resolved.id));
        if (importer) candidates.push(normalize(path.resolve(path.dirname(importer), source)));
        for (const candidate of candidates) {
          const rule = matchRule(byUpstreamPath, candidate);
          if (!rule) continue;
          substitutions.set(`${rule.upstreamPath} ${importer ?? ''}`, {
            upstreamPath: rule.upstreamPath,
            target: rule.target,
            requestedAs: source,
            requester: importer ? path.relative(workspaceRoot, importer).replace(/\\/g, '/').toLowerCase() : null,
            decision: rule.decision ?? null,
          });
          return { id: path.join(here, rule.target), moduleSideEffects: rule.sideEffects ?? false };
        }
        return null;
      },
    },

    // Proof, not intention: every substitution is recorded and written out so `make check-bundle`
    // can assert that each configured rule actually fired against this build. A renamed import path
    // or a config that stopped loading the plugin shows up as a missing entry there.
    writeBundle(outputOptions) {
      if (options.bootstrap === true) {
        const dir = outputOptions?.dir
          ? path.resolve(outputOptions.dir)
          : path.dirname(path.resolve(outputOptions?.file ?? 'out/main.cjs'));
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, BOOTSTRAP_FILE), bootstrapSource(readEdition(), readWin7Plan()), 'utf8');
      }
      const target = process.env.KIMI_EDITION_REPORT ?? path.join(workspaceRoot, '..', 'dist', 'edition-applied.json');
      // Several builds (main, preload workers, renderer) write the same report: merge, so the check
      // can require every rule to have fired in at least one of them and see which.
      const previous = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : { substitutions: [], builds: [] };
      const keyOf = (item) => `${item.upstreamPath} ${item.requester ?? ''}`;
      const byRule = new Map((previous.substitutions ?? []).filter((item) => activePaths.has(item.upstreamPath)).map((item) => [keyOf(item), item]));
      for (const item of substitutions.values()) byRule.set(keyOf(item), item);
      const report = {
        generatedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
        workspaceRoot,
        edition: readEdition().id,
        builds: [...new Set([...(previous.builds ?? []), ...buildNames])],
        substitutions: [...byRule.values()].sort((a, b) => a.upstreamPath.localeCompare(b.upstreamPath)),
      };
      try {
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, `${JSON.stringify(report, null, 2)}
`, 'utf8');
      } catch (error) {
        log(`[kimi-win7:edition] could not write the substitution report: ${error.message}`);
      }
      if (report.substitutions.length) {
        log(`[kimi-win7:edition] replaced ${report.substitutions.length} upstream module(s):`);
        for (const item of report.substitutions) log(`  - ${item.upstreamPath} → ${item.target} (via ${item.requester})`);
      }
    },
  };
}

function matchRule(map, candidate) {
  for (const [upstreamPath, rule] of map) {
    if (candidate === upstreamPath || candidate === `${upstreamPath}.ts` || candidate.endsWith(path.sep + rule.upstreamPath.replace(/\//g, path.sep))) {
      return rule;
    }
  }
  return null;
}

function normalize(target) {
  return path.resolve(target).replace(/\\/g, '/').toLowerCase();
}

export { normalize };
