// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Build-time edition plugin. Used by both bundles (tsdown for main/preload, vite for the
// renderer), because an edition that differs between processes is worse than either choice.
//
// Two mechanisms only, on purpose:
//   defines  → one inlined constant (`__KIMI_EDITION__`), so runtime feature() is a property
//              lookup on data that is already in the bundle; no file IO, no env parsing.
//   resolveId→ replaces whole upstream modules (aliases.json). Line-level edits to upstream
//              source are the patch series' job; this file never patches code.
import { existsSync, readFileSync } from 'node:fs';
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

/**
 * @param {{workspaceRoot?: string, log?: (msg: string) => void}} [options]
 * @returns a Rollup/Rolldown/Vite plugin
 */
export function editionPlugin(options = {}) {
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const log = options.log ?? (() => {});
  const aliases = readAliases();
  const byUpstreamPath = new Map(aliases.replacements.map((rule) => [normalize(path.join(workspaceRoot, rule.upstreamPath)), rule]));
  const replaced = new Set();

  return {
    name: 'kimi-win7:edition',
    // Run before upstream's own resolvers so a replaced module never reaches the real file.
    enforce: 'pre',

    resolveId: {
      order: 'pre',
      async handler(source, importer) {
        if (!source || source.startsWith('\0')) return null;
        const resolved = this.resolve ? await this.resolve(source, importer, { skipSelf: true }) : null;
        const candidates = [];
        if (resolved?.id) candidates.push(normalize(resolved.id));
        if (importer) candidates.push(normalize(path.resolve(path.dirname(importer), source)));
        for (const candidate of candidates) {
          const rule = matchRule(byUpstreamPath, candidate);
          if (!rule) continue;
          replaced.add(rule.upstreamPath);
          return { id: path.join(here, rule.target), moduleSideEffects: rule.sideEffects ?? false };
        }
        return null;
      },
    },

    buildEnd() {
      if (replaced.size === 0) return;
      log(`[kimi-win7:edition] replaced ${replaced.size} upstream module(s):`);
      for (const p of [...replaced].sort()) log(`  - ${p}`);
    },

    transformIndexHtml: undefined,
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
