// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make win7-graph --entry <image>` — follow the real load chain and say where it breaks.
//
// Checking one image's imports against the Windows 7 export table answers "does this file need an
// API that does not exist?". It does not answer what the loader actually does, because loading a
// program drags in its dependencies, and their dependencies: a program can fail with
// STATUS_ENTRYPOINT_NOT_FOUND for a symbol two levels down. This walks that graph.
//
// Rules, matching what the loader does on Windows 7:
//   * an import from a module shipped inside the package is satisfied only if that module's own
//     export table has the name (this is the check `win7 imports` was missing);
//   * an import from a system module is satisfied only if the real Windows 7 export dump has it;
//   * an api-set module that Windows 7's schema does not know must itself be shipped (a forwarder);
//   * anything unresolved is reported with the chain that reached it, which is the actionable part.
import { readFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { exists, fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';
import { PeFile } from '../lib/pe.mjs';
import { availableVersions, loadExports } from './symbols.mjs';

async function walkImages(dir, depth = 0, out = []) {
  if (depth > 8) return out;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walkImages(full, depth + 1, out);
    else if (/\.(exe|dll|node)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

/** Load every image in the package once: exports and imports, keyed by lowercased file name. */
export async function buildIndex(root) {
  const index = new Map();
  for (const file of await walkImages(root)) {
    let pe;
    try {
      pe = await PeFile.open(file);
      if (!pe.isPe) continue;
    } catch {
      continue;
    }
    const key = path.basename(file).toLowerCase();
    if (index.has(key)) continue; // duplicate helper copies elsewhere in the package
    const staticImports = pe.imports();
    const delayImports = pe.delayImports();
    index.set(key, {
      file,
      exports: new Map(pe.exportTable().map((e) => [e.name, e.forward])),
      imports: [...staticImports, ...delayImports].map((imp) => ({ dll: imp.dll.toLowerCase(), names: imp.functions.map((f) => f.name).filter(Boolean) })),
      importDirRva: pe.ntHeader.importRva,
      delayImportDirRva: pe.ntHeader.delayImportRva,
      delayCount: delayImports.length,
      staticCount: staticImports.length,
    });
  }
  return index;
}

/**
 * Resolve one exported name, following forwarder exports the way the loader does.
 * @returns {{ ok: true } | { ok: false, module: string, kind: string, via: string[] }}
 */
function resolveExport(index, win7, moduleKey, name, depth = 0, via = []) {
  const dll = moduleKey.endsWith('.dll') ? moduleKey : `${moduleKey}.dll`;
  const chain = [...via, dll];
  const shipped = index.get(dll);
  const systemTable = win7?.get(dll);
  if (!shipped && !systemTable) return { ok: false, module: dll, kind: 'module-unavailable', via: chain };
  if (shipped) {
    if (!shipped.exports.has(name)) return { ok: false, module: dll, kind: 'symbol-not-exported', via: chain };
    const forward = shipped.exports.get(name);
    if (!forward) return { ok: true };
    if (depth > 4) return { ok: false, module: dll, kind: 'forward-loop', via: chain };
    if (!forward.dll) {
      // Forwarded by ordinal (`#12`): only the system table can say what that number is, and the
      // dumps do not carry ordinals. Say so rather than calling it resolved.
      return { ok: false, module: dll, kind: 'forward-by-ordinal', via: chain };
    }
    const next = resolveExport(index, win7, forward.dll, forward.symbol, depth + 1, chain);
    return next.ok ? next : { ...next, kind: next.kind === 'module-unavailable' ? 'forward-module-missing' : `forward-${next.kind}` };
  }
  return systemTable.has(name) ? { ok: true } : { ok: false, module: dll, kind: 'not-on-windows-7', via: chain };
}

export async function resolveChain({ root, entry, index, win7 }) {
  const start = path.basename(entry).toLowerCase();
  const seen = new Set();
  const unresolved = [];
  const queue = [[start, [start]]];
  let visitedImages = 0;

  while (queue.length) {
    const [key, chain] = queue.shift();
    if (seen.has(key)) continue;
    seen.add(key);
    const image = index.get(key);
    if (image && image.delayImportDirRva && image.delayCount === 0) {
      unresolved.push({ module: key, kind: 'delay-imports-unreadable', chain });
      continue;
    }
    if (image && image.importDirRva && image.staticCount === 0) {
      // The header declares an import directory and we read none of it. That is either a broken
      // image (a rewrite that moved data the loader cannot follow) or a hole in the reader - both
      // are failures. Reading it as "no unresolved imports" would be a false green.
      unresolved.push({ module: key, kind: 'imports-unreadable', chain });
      continue;
    }
    if (!image) {
      if (win7) continue; // a system module we do not model; handled by the per-import check below
      unresolved.push({ module: key, kind: 'module-not-found', chain });
      continue;
    }
    visitedImages += 1;
    for (const imp of image.imports) {
      const target = imp.dll;
      const shipped = index.get(target);
      const systemTable = win7?.get(target);
      if (!shipped && !systemTable) {
        // An api-set name Windows 7 does not know, and no forwarder file ships it: the load fails here.
        unresolved.push({ module: target, kind: 'module-unavailable', chain: [...chain, target] });
        continue;
      }
      for (const name of imp.names) {
        const result = resolveExport(index, win7, target, name);
        if (!result.ok && result.kind !== 'module-unavailable') {
          unresolved.push({ module: target, name, kind: result.kind, chain: [...chain, ...result.via] });
        }
      }
      if (shipped && !chain.includes(target) && chain.length < 8) queue.push([target, [...chain, target]]);
    }
  }
  return { entry: start, imagesVisited: visitedImages, unresolved };
}

function keyOf(u) {
  return `${u.module}!${u.name ?? ''}`;
}

export async function run(argv) {
  const root = argv['--root'] ? path.resolve(argv['--root']) : null;
  if (!root) fail('usage: node tools/cli.mjs win7 graph --root <dir> --entry <image> [--entry …]');
  const entries = [argv['--entry'] ?? [], argv._?.slice(1) ?? []].flat().filter(Boolean);
  if (!entries.length) fail('no --entry given (an exe or dll inside --root)');

  const index = await buildIndex(root);
  const versions = availableVersions();
  const win7 = versions.includes('6.1') ? await loadExports('6.1') : null;
  if (!win7) log('warning: no Windows 7 export dump (run `make vendor`); system-module imports are not verified');

  // Tracked gaps are stated, not hidden and not fatal: the build says what is open and why.
  const knownPath = argv['--known-open'] === false ? null : resolveRepo('config', 'win7-known-open.json');
  const known = knownPath && existsSync(knownPath) ? (JSON.parse(readFileSync(knownPath, 'utf8')).entries ?? []) : [];
  const knownKey = (u) => `${u.module}!${u.name ?? ''}`;
  const matches = (k, u) => k.module.toLowerCase() === u.module.toLowerCase() && (!k.name || k.name === u.name);
  let problems = 0;
  for (const entry of entries) {
    const result = await resolveChain({ root, entry, index, win7 });
    log(`\nchain from ${entry}: ${result.imagesVisited} image(s) reachable, ${result.unresolved.length} unresolved`);
    const shown = new Set();
    for (const u of result.unresolved) {
      const key = `${u.module}|${u.name ?? ''}`;
      if (shown.has(key)) continue;
      const isKnown = known.some((k) => matches(k, u));
      if (isKnown) {
        log(`  KNOWN OPEN (${keyOf(u)})   ${u.module}${u.name ? `!${u.name}` : ''}   via ${u.chain.join(' -> ')}`);
        continue;
      }
      shown.add(key);
      log(`  ${u.kind.padEnd(20)} ${u.module}${u.name ? `!${u.name}` : ''}   via ${u.chain.join(' -> ')}`);
    }
    problems += result.unresolved.filter((u) => !known.some((k) => matches(k, u))).length;
  }
  log(`\nwin7-graph: ${problems} unresolved edge(s) across ${entries.length} chain(s)`);
  if (problems && argv['--report-only'] !== true) fail(`${problems} import(s) cannot be satisfied on Windows 7`);
  return { ok: problems === 0, problems };
}
