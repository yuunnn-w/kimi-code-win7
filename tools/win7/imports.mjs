// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make win7-imports [dir]` — read the import tables of everything we ship and say, precisely,
// what the Windows 7 loader will refuse. This is what makes the compat kit data driven: its
// forwarder DLLs and fixups come from what the binaries actually ask for, never from a guessed
// list. Final confirmation still belongs to YY.Depends.Analyzer and a real Win7 VM.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exists, fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';
import { PeFile, flattenImports } from '../lib/pe.mjs';
import { CONFIG } from '../lib/paths.mjs';
import { loadWin7Table } from '../lib/win7table.mjs';

async function loadWin7Exports() {
  try {
    const { availableVersions, loadExports } = await import('./symbols.mjs');
    return availableVersions().includes('6.1') ? await loadExports('6.1') : null;
  } catch {
    return null;
  }
}

/** DLLs present on a clean Windows 7 x64 that a modern binary may legitimately link. */
const WIN7_SYSTEM_DLLS = new Set([
  'advapi32.dll', 'bcrypt.dll', 'cfgmgr32.dll', 'comctl32.dll', 'comdlg32.dll', 'credui.dll',
  'crypt32.dll', 'dbghelp.dll', 'dwmapi.dll', 'gdi32.dll', 'gdiplus.dll', 'iphlpapi.dll',
  'kernel32.dll', 'kernelbase.dll', 'msimg32.dll', 'msvcrt.dll', 'ncrypt.dll', 'ntdll.dll',
  'ole32.dll', 'oleaut32.dll', 'pdh.dll', 'psapi.dll', 'secur32.dll', 'sechost.dll', 'setupapi.dll',
  'shell32.dll', 'shlwapi.dll', 'user32.dll', 'userenv.dll', 'uxtheme.dll', 'version.dll',
  'winhttp.dll', 'wininet.dll', 'winmm.dll', 'wtsapi32.dll', 'ws2_32.dll',
  'dwrite.dll', 'netapi32.dll', 'rpcrt4.dll', 'user32.dll', 'kernel.appcore.dll', 'dbghelp.dll',
]);

export const APISET_PREFIXES = ['api-ms-win-', 'ext-ms-win-', 'api-ms-', 'ext-ms-'];
export const KIT_MODULE = 'win7fixups.dll';
export const isCrtSet = (name) => name.startsWith('api-ms-win-crt-') || name === 'ucrtbase.dll' || name.startsWith('vcruntime');
export const isApiSet = (name) => APISET_PREFIXES.some((p) => name.startsWith(p));

async function walk(dir, depth = 0, out = []) {
  if (depth > 6) return out;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, depth + 1, out);
    else if (/\.(exe|dll|node|efi|sys)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * Scan every PE under `dir` against the Win7 table.
 * Shared by this tool (the report) and by `kit build` (which forwarders it must provide).
 * @returns {{report: object, perBinary: object[]}}
 */
export async function collectImports(dir, tableArg, options = {}) {
  const allMachines = options.allMachines === true;
  const table = tableArg ?? (await loadWin7Table());
  const byFunction = new Map(table.functions.map((f) => [f.name, f]));
  const semanticKitNames = new Set((table.semanticRedirects ?? []).filter((r) => r.kit === 'win7fixups').map((r) => r.name));
  const byDelayOrdinal = new Map(table.functions.filter((f) => f.delayOrdinal).map((f) => [String(f.delayOrdinal), f.name]));
  const absentSets = new Set([
    ...table.apiSetsNotOnWin7.map((s) => s.name.toLowerCase()),
    ...(table.dllsNotOnWin7 ?? []).map((d) => d.name.toLowerCase()),
  ]);
  // The curated table says what we intend to do about a gap; it is not the definition of a gap.
  // When the real Windows 7 export dump is available (make vendor), it decides — which is how
  // 13 kernel32 imports the table had never heard of became visible on hardware.
  const win7Exports = await loadWin7Exports();
  const knownHostFor = (name) => {
    if (!win7Exports) return null;
    for (const [dll, set] of win7Exports) if (set.has(name)) return dll;
    return null;
  };

  const files = await walk(dir);
  if (!files.length) fail(`no PE files under ${dir}`);
  // Anything the package ships itself (msys-2.0.dll, winpty.dll, our kit) is not a system
  // dependency; flagging those as unknown hides the real gaps.
  const shipped = new Set(files.map((f) => path.basename(f).toLowerCase()));

  const shippedDll = (dll) => shipped.has(String(dll).toLowerCase());
  const perBinary = [];
  const skipped = [];
  const missing = new Map();
  const unknownDlls = new Map();
  const absentImporters = new Map();
  let total = 0;

  for (const file of files) {
    let pe;
    try {
      pe = await PeFile.open(file);
    } catch {
      continue;
    }
    if (!pe.isPe) continue;
    const arch = pe.ntHeader.machine;
    if (arch && arch !== 'x64' && !allMachines) {
      skipped.push({ file, machine: arch });
      continue; // our target is Win7 x64; foreign-architecture binaries are not loaded there
    }
    const flat = flattenImports([...pe.imports(), ...pe.delayImports()]);
    const findings = [];
    for (const [dll, names] of flat) {
      // Anything the package ships itself is satisfied by construction: the kit and the forwarder
      // DLLs sit next to the exe, and kit build has already proved their exports exist.
      // Imports naming an executable (e.g. a .node addon's delay import of node.exe) are answered by
      // the host process image at runtime, never by a system DLL on Windows 7 - do not charge them to the kit.
      if (/\.exe$/i.test(dll)) continue;
      if (dll === KIT_MODULE) {
        // An import of the kit is not satisfied by the file being there — the name has to be
        // something the kit was built to answer. Every re-attributed descriptor asks for names that
        // do have a Windows 7 home, and reports/win7-shimimports.json says which those are.
        if (options.kitForwards) {
          for (const name of names) {
            if (options.kitForwards.has(name)) continue;
            if (String(name).startsWith('#') && byDelayOrdinal.has(String(name).slice(1))) continue;
            const row = byFunction.get(name);
            if (row && row.kit === 'win7fixups') continue;
            if (semanticKitNames.has(name)) continue; // declared in semanticRedirects: implemented by kit C (covered by mustImportFromKit)
            findings.push({ kind: 'kit-name-unexplained', dll, name });
            record(missing, { name, host: dll, strategy: 'undefined', kit: 'win7fixups', confidence: 'assumed' });
          }
        }
        continue;
      }
      if (shipped.has(dll)) continue;
      const knownAbsent = absentSets.has(dll) || absentSets.has(`${dll}.dll`);
      // Which file asks for a module Windows 7 does not have is the question every future fix starts
      // from. Without this, the report only says "this name is absent" and a maintainer has to guess
      // whether it is the app, Electron, or one dependency's prebuild - and those have different fixes.
      if (isApiSet(dll) || knownAbsent) {
        const seen = absentImporters.get(dll) ?? [];
        if (!seen.includes(file)) seen.push(file);
        absentImporters.set(dll, seen);
      }
      if (!isApiSet(dll) && !knownAbsent && !shipped.has(dll) && !WIN7_SYSTEM_DLLS.has(dll) && !isCrtSet(dll)) {
        unknownDlls.set(dll, (unknownDlls.get(dll) ?? 0) + 1);
        findings.push({ kind: 'unknown-dll', dll });
      }
      for (const name of names) {
        total += 1;
        if (win7Exports && !shippedDll(dll)) {
          const host = knownHostFor(name);
          if (host) continue;                       // present on Windows 7 (possibly under another host DLL)
          if (isCrtSet(dll)) { findings.push({ kind: 'needs-crt-floor', dll, name }); continue; }
          if (byFunction.has(name)) {
            const covered = byFunction.get(name);
            // Covered is not the same as fine: the kit has to provide it on every build.
            findings.push({ kind: 'needs-kit-covered', dll, name, strategy: covered.strategy, kit: covered.kit });
            record(missing, { name, host: dll, strategy: covered.strategy, kit: covered.kit, confidence: covered.confidence, covered: true });
            continue;
          }
          findings.push({ kind: 'missing-on-win7', dll, name });
          record(missing, { name, host: dll, strategy: 'undefined', kit: 'unknown', confidence: 'verified' });
          continue;
        }
        const known = byFunction.get(name);
        if (known) {
          if (known.strategy !== 'present') {
            findings.push({ kind: 'needs-kit', dll, name, strategy: known.strategy, kit: known.kit, confidence: known.confidence });
            record(missing, { name, host: dll, declaredHost: known.host, strategy: known.strategy, kit: known.kit, confidence: known.confidence });
          }
          continue;
        }
        if (isCrtSet(dll)) {
          findings.push({ kind: 'needs-crt-floor', dll, name });
          continue;
        }
        if (absentSets.has(dll) || absentSets.has(`${dll}.dll`)) {
          findings.push({ kind: 'unresolved-set-member', dll, name });
          record(missing, { name, host: dll, strategy: 'undefined', kit: 'apiset', confidence: 'assumed' });
        }
      }
    }
    perBinary.push({
      file: path.relative(resolveRepo('.'), file).replace(/\\/g, '/'),
      machine: pe.ntHeader.machine,
      format: pe.ntHeader.magic,
      dlls: [...flat.keys()].sort(),
      importCount: [...flat.values()].reduce((n, s) => n + s.size, 0),
      findings: findings.sort((a, b) => String(a.name ?? a.dll).localeCompare(String(b.name ?? b.dll))),
    });
  }

  const report = {
    scannedDir: dir.replace(/\\/g, '/'),
    binaries: perBinary.length,
    importsSeen: total,
    needsKit: [...missing.values()].map((m) => ({ ...m, seenIn: [...m.seenIn] })).sort((a, b) => a.name.localeCompare(b.name)),
    unhandled: [...missing.values()].filter((m) => m.strategy === 'undefined').map((m) => ({ ...m, seenIn: [...m.seenIn] })).sort((a, b) => a.name.localeCompare(b.name)),
    absentDlls: [...absentSets],
    absentImporters: [...absentImporters.entries()]
      .map(([dll, files]) => ({ dll, files }))
      .sort((a, b) => b.files.length - a.files.length || a.dll.localeCompare(b.dll)),
    ucrtImporters: perBinary.filter((b) => b.findings.some((f) => f.kind === 'needs-crt-floor')).map((b) => b.file),
    unknownDlls: [...unknownDlls.entries()].sort((a, b) => b[1] - a[1]),
    skippedNonTargetArch: skipped,
    binariesWithFindings: perBinary.filter((b) => b.findings.length).map((b) => b.file),
  };
  return { report, perBinary };
}

function record(map, entry) {
  if (!map.has(entry.name)) map.set(entry.name, { ...entry, seenIn: new Set() });
  map.get(entry.name).seenIn.add(entry.host);
}

/**
 * Forwarder plan: which api-set DLLs must exist next to the exe, and which of their names have to
 * be implemented by win7fixups.dll. Names with no implementation are returned separately so the
 * kit build can say exactly what is missing instead of emitting a broken DLL.
 */
export function forwarderPlan(report) {
  const absent = new Set((report.absentDlls ?? []).map((d) => String(d).toLowerCase()));
  const bySet = new Map();
  for (const item of report.needsKit) {
    const host = String(item.host).toLowerCase();
    // A forwarder DLL is needed when the import comes from an api-set Win7 does not know, or from
    // a whole DLL that does not exist on Win7 at all (bcryptprimitives.dll).
    if (!isApiSet(host) && !absent.has(host) && !absent.has(`${host}.dll`)) continue;
    const bare = host.replace(/\.dll$/, '');
    if (!bySet.has(bare)) bySet.set(bare, new Set());
    bySet.get(bare).add(item.name);
  }
  return [...bySet.entries()]
    .map(([set, names]) => ({ set, names: [...names].sort() }))
    .sort((a, b) => a.set.localeCompare(b.set));
}

export async function emitDefs(plan, outDir) {
  await mkdir(outDir, { recursive: true });
  const written = [];
  for (const { set, names } of plan) {
    // No LIBRARY statement: the file name IS the DLL name the loader looks for, and a LIBRARY line
    // with dashes is rejected by some linkers for no benefit.
    const body = ['EXPORTS', ...names.map((n) => `  ${n}=win7fixups.${n}`)].join('\n');
    const file = path.join(outDir, `${set}.def`);
    await writeFile(file, `${body}\n`, 'utf8');
    written.push({ set, file, names });
  }
  return written;
}

export async function run(argv) {
  const dirs = (argv['--dir'] ? [argv['--dir']] : argv._?.length ? argv._ : null) ?? (await defaultDir(argv));
  if (!dirs || !dirs.length) fail('nothing to scan — pass a directory: `make win7-imports DIR=dist/win-unpacked`');

  const table = await loadWin7Table();
  const shimFile = resolveRepo('reports', 'win7-shimimports.json');
  const kitForwards = await exists(shimFile)
    ? new Map(((await readJson(shimFile)).forwards ?? []).map((f) => [f.name, f.host]))
    : null;
  if (kitForwards) log(`kit forward list: ${kitForwards.size} name(s) from reports/win7-shimimports.json`);
  const merged = { scannedDirs: [], binaries: 0, importsSeen: 0, needsKit: [], unhandled: [], ucrtImporters: [], unknownDlls: [], binariesWithFindings: [], absentDlls: [], absentImporters: new Map() };
  for (const dir of dirs) {
    const { report } = await collectImports(dir, table, { allMachines: argv['--all-machines'] === true, kitForwards });
    merged.scannedDirs.push(report.scannedDir);
    merged.binaries += report.binaries;
    merged.importsSeen += report.importsSeen;
    merged.absentDlls = [...new Set([...merged.absentDlls, ...report.absentDlls])];
    for (const { dll, files } of report.absentImporters ?? []) {
      const seen = merged.absentImporters.get(dll) ?? new Set();
      for (const f of files) seen.add(f);
      merged.absentImporters.set(dll, seen);
    }
    mergeSymbolSets(merged, report);
  }

  await mkdir(resolveRepo('reports'), { recursive: true });
  await writeFile(path.join(resolveRepo('reports', 'win7-imports.json')), `${JSON.stringify(merged, null, 2)}\n`, 'utf8');

  log(`win7-imports: scanned ${merged.scannedDirs.join(', ')}`);
  log(`  ${merged.binaries} PE file(s), ${merged.importsSeen} import entries`);
  const covered = merged.needsKit.filter((x) => x.covered);
  log(`  symbols needing the kit (covered by a policy row): ${covered.length}`);
  for (const m of covered) log(`    ${m.name.padEnd(34)} ${m.strategy.padEnd(9)} via ${m.host}`);
  log(`  symbols needing our kit: ${merged.needsKit.length - merged.unhandled.length}`);
  for (const m of merged.needsKit.filter((x) => x.strategy !== 'undefined')) {
    log(`    ${m.name.padEnd(34)} ${m.strategy.padEnd(9)} via ${m.host}${m.confidence === 'assumed' ? '   [assumed — confirm on Win7]' : ''}`);
  }
  log(`  NOT ON WINDOWS 7 and without a policy row: ${merged.unhandled.length}`);
  for (const m of merged.unhandled) log(`    ${m.name.padEnd(34)} via ${m.host}   ← add a table row + an implementation under compat/`);
  log(`  UCRT importers (rebuild with static CRT / VC-LTL5): ${merged.ucrtImporters.length}`);
  for (const f of merged.ucrtImporters) log(`    ${f}`);
  const extraForwarders = forwarderPlan(merged).filter((f) => !/^api-ms-|^ext-ms-/.test(f.set));
  if (extraForwarders.length) {
    log(`  whole DLLs that Win7 does not have (the kit ships a forwarder instead): ${extraForwarders.length}`);
    for (const f of extraForwarders) log(`    ${f.set}.dll → ${f.names.join(', ')}`);
  }
  const attributed = (merged.absentImporters instanceof Map
    ? [...merged.absentImporters.entries()]
    : (merged.absentImporters ?? []).map((r) => [r.dll, r.files])
  ).filter(([, files]) => files.length);
  if (attributed.length) {
    log(`  modules Windows 7 lacks, with the files that ask for them (${attributed.length})`);
    for (const [dll, files] of attributed.slice(0, 12)) {
      log(`    ${dll} ← ${files.length} file(s): ${files.slice(0, 3).map((f) => f.split('/').pop()).join(', ')}${files.length > 3 ? ' …' : ''}`);
    }
  }
  if (merged.unknownDlls.length) {
    log(`  DLLs not in the known-Win7 list (verify each): ${merged.unknownDlls.length}`);
    for (const [dll, n] of merged.unknownDlls.slice(0, 20)) log(`    ${dll} (imported by ${n} file(s))`);
  }

  const plan = forwarderPlan(merged);
  if (plan.length) {
    log(`  api-set forwarder DLLs the kit must provide: ${plan.length}`);
    for (const { set, names } of plan) log(`    ${set}.dll → ${names.join(', ')}`);
  }
  if (argv['--emit-def']) {
    for (const w of await emitDefs(plan, path.resolve(argv['--emit-def']))) log(`wrote ${path.basename(w.file)} (${w.names.length} forwarders)`);
  }
  log('report: reports/win7-imports.json');
  if (merged.unhandled.length && !argv['--report-only']) {
    fail(`${merged.unhandled.length} imported symbol(s) have no Win7 resolution — the compat kit is incomplete`);
  }
  return merged;
}

function mergeSymbolSets(merged, report) {
  for (const key of ['needsKit', 'unhandled']) {
    for (const item of report[key]) {
      const existing = merged[key].find((x) => x.name === item.name);
      if (existing) existing.seenIn = [...new Set([...existing.seenIn, ...item.seenIn])];
      else merged[key].push({ ...item });
    }
  }
  merged.ucrtImporters.push(...report.ucrtImporters);
  merged.binariesWithFindings.push(...report.binariesWithFindings);
  const unknown = new Map(merged.unknownDlls);
  for (const [dll, n] of report.unknownDlls) unknown.set(dll, (unknown.get(dll) ?? 0) + n);
  merged.unknownDlls = [...unknown.entries()].sort((a, b) => b[1] - a[1]);
}

async function defaultDir(argv) {
  for (const candidate of [resolveRepo('dist', 'win-unpacked'), resolveRepo('dist')]) {
    if (await exists(candidate)) return [candidate];
  }
  if (argv['--system']) return [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')];
  return null;
}
