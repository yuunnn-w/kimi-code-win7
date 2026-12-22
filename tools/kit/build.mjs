// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make kit` — build the built-in Windows 7 compat kit that ships inside the installer.
//
// What lands in compat/out/:
//   win7fixups.dll              implementations for the missing APIs (compat/src/win7fixups.c)
//   api-ms-win-*.dll            api-set forwarder DLLs, generated from what the build actually imports
//   manifest.json               what the kit provides (docs + the runtime self-check use this)
//
// Why the forwarders exist: on Win7 the loader resolves `api-ms-win-*` names through
// apisetschema.dll, which does not know the Win8-era sets; when a name is unknown the loader falls
// back to the ordinary search order and finds our file next to the exe, then follows the forwarder
// into win7fixups.dll. Nothing is registered, injected or hooked — that is the whole reason this is
// our kit and not somebody else's loader, and why antivirus does not see a foreign DLL in the process.
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exists, fail, log, readJson, readText, resolveRepo } from '../lib/fsx.mjs';
import { COMPAT_DIR, CONFIG, WORK_DIR } from '../lib/paths.mjs';
import { loadWin7Table } from '../lib/win7table.mjs';
import { collectImports, forwarderPlan, emitDefs } from '../win7/imports.mjs';
import { PeFile } from '../lib/pe.mjs';

const OUT_DIR = path.join(COMPAT_DIR, 'out');
const SOURCE = path.join(COMPAT_DIR, 'src', 'win7fixups.c');

const COMPILER_CANDIDATES = [process.env.KIMI_KIT_CC, 'x86_64-w64-mingw32-gcc', 'gcc', 'clang'];

function findCompiler() {
  for (const candidate of COMPILER_CANDIDATES.filter(Boolean)) {
    const r = spawnSync(candidate, ['--version'], { stdio: 'ignore' });
    if (!r.error && r.status === 0) return candidate;
  }
  return null;
}

/** Directories whose import tables define what the kit must cover. */
async function scanDirs(argv) {
  const explicit = argv['--scan'] ? String(argv['--scan']).split(path.delimiter).filter(Boolean) : null;
  // same shape as every other return: explicit scans are facts, never advisory
  if (explicit) return { dirs: explicit, advisory: [] };
  const candidates = [
    path.join(WORK_DIR, 'packages', 'pi-tui', 'native', 'win32', 'prebuilds'),
    path.join(WORK_DIR, 'apps', 'desktop', 'native'),
    resolveRepo('dist', 'win-unpacked'),
  ];
  const found = [];
  for (const c of candidates) if (await exists(c)) found.push(c);
  const packaged = resolveRepo('dist', 'win-unpacked');
  if (found.length && (await exists(packaged))) return { dirs: found, advisory: [] };
  // Until a real package exists, also pre-scan the Node runtime on this host: Pre-scan the Node runtime on this host: the app embeds a runtime of the
  // same vintage, so the api-sets it asks for are the set the kit must cover anyway. This is a
  // stand-in, and the log says so; it is never used once dist/ exists.
  const host = path.dirname(process.execPath);
  log(`no dist/win-unpacked yet; pre-scanning the host Node runtime (${host}) as a stand-in`);
  // The stand-in stays advisory: it decides nothing about what the kit generates or whether the
  // build passes. A host binary is not in the package - the app embeds its own runtime - and letting
  // its import table reach the generator put api-set forwarders into the shipped tree that no
  // packaged image asks for, and made the recipe red over whatever Node this machine happens to have.
  // That is also why a workstation package and a CI one differed. afterPack re-scans the real
  // package, and only that scan is authoritative.
  return { dirs: found, advisory: [host] };
}

/** Table rows claiming an implementation must actually exist in the C source. */
export async function verifyImplementations(table) {
  const source = await readText(SOURCE);
  const problems = [];
  for (const row of table.functions) {
    if (row.kit !== 'win7fixups' && row.kit !== 'apiset') continue;
    const name = row.name;
    const declared = new RegExp(`__declspec\\(dllexport\\)[^;{]*\\b${name}\\s*\\(`).test(source);
    if (!declared) problems.push(`${name} (kit=${row.kit}) has no implementation in compat/src/win7fixups.c`);
  }
  return problems;
}

/**
 * A forwarder is a promise about the other side: the name has to exist in that module on the machine
 * we target. These names came from an image's own import table, so this is where an unrecognised
 * Windows 7 gap would hide once the descriptor belongs to the kit.
 */
export async function checkForwardTargets(forwards) {
  const { availableVersions, loadExports } = await import('../win7/symbols.mjs');
  if (!availableVersions().includes('6.1')) {
    log('no Windows 7 export dump under vendor/ — run `make vendor`; forwarder targets not checked');
    return [];
  }
  const tables = await loadExports('6.1');
  const problems = [];
  for (const f of forwards) {
    const dll = `${String(f.host).toLowerCase().replace(/\.dll$/, '')}.dll`;
    const set = tables.get(dll);
    if (!set) problems.push(`${f.name}: forwarded to ${dll}, which is not a module on Windows 7`);
    else if (!set.has(f.name)) problems.push(`${f.name}: ${dll} does not export it on Windows 7`);
  }
  return problems;
}

export async function run(argv) {
  const table = await loadWin7Table();
  await mkdir(OUT_DIR, { recursive: true });

  const implementationProblems = await verifyImplementations(table);
  for (const p of implementationProblems) log(`TABLE/SOURCE MISMATCH: ${p}`);

  const { dirs, advisory } = await scanDirs(argv);
  if (!dirs.length) log('no built binaries to scan yet (run `make work` and build first); using the table as the only input');
  const merged = { needsKit: [], absentDlls: [] };
  for (const dir of [...dirs, ...advisory]) {
    const isAdvisory = advisory.includes(dir);
    let report;
    try {
      ({ report } = await collectImports(dir, table));
    } catch (error) {
      log(`skipped ${dir}: ${error.message}`);
      continue;
    }
    log(`scanned ${dir} (${report.binaries} PE file(s))${isAdvisory ? ' [advisory: not part of the package]' : ''}`);
    if (isAdvisory) {
      if (report.unhandled.length) log(`  advisory, not covered either (no action taken): ${report.unhandled.map((u) => u.name).join(', ')}`);
      continue;
    }
    merged.needsKit.push(...report.needsKit);
    merged.absentDlls = [...new Set([...merged.absentDlls, ...report.absentDlls])];
    if (report.unhandled.length) {
      log(`UNCOVERED: ${report.unhandled.map((u) => u.name).join(', ')} — add a row to config/win7-missing.json and implement it`);
    }
  }
  const plan = forwarderPlan({ needsKit: merged.needsKit, absentDlls: merged.absentDlls });
  const defs = await emitDefs(plan, OUT_DIR);
  for (const d of defs) log(`generated ${path.basename(d.file)} → ${d.set}.dll (${d.names.length} forwarders)`);

  // Names that reached us because a whole import descriptor was re-attributed (win7 shimimports):
  // the kit has to answer for every one of them, forwarding the ones the OS does have.
  const shimReportFile = resolveRepo('reports', 'win7-shimimports.json');
  const extraForwards = [];
  const extraOrdinals = [];
  // C source is authoritative for symbols the kit implements itself: any __declspec(dllexport)
  // function in win7fixups.c must not also get a .def forwarder entry (e.g. DuplicateHandle is a
  // semantic override of an API Win7 has, so it deliberately has no win7-missing.json row).
  const cSource = await readText(SOURCE);
  const cImplemented = new Set();
  for (const m of cSource.matchAll(/__declspec\s*\(\s*dllexport\s*\)\s*[^;{]*?\b([A-Za-z_]\w*)\s*\(/g)) {
    cImplemented.add(m[1]);
  }
  const cImplementedNames = [...cImplemented];
  if (await exists(shimReportFile)) {
    const rep = await readJson(shimReportFile);
    const implemented = new Set(table.functions.filter((f) => f.kit === 'win7fixups').map((f) => f.name));
    for (const f of rep.forwards ?? []) {
      if (!implemented.has(f.name) && !cImplemented.has(f.name)) extraForwards.push(f);
    }
    for (const o of rep.ordinals ?? []) {
      if (!o.name || !o.ordinal || !implemented.has(o.name)) fail(`kit ordinal export ${JSON.stringify(o)} must name a kit implementation`);
      extraOrdinals.push(o);
    }
  }
  const forwardDef = path.join(OUT_DIR, 'win7fixups-forward.def');
  if (extraForwards.length || extraOrdinals.length) {
    // A forwarder is a promise about the *other* side: the name has to exist in that module on the
    // machine we target. The names came from an image's own descriptor, so this is where an
    // unrecognised Win7 gap would hide once its descriptor belongs to the kit.
    const problems = await checkForwardTargets(extraForwards);
    for (const p of problems) log(`FORWARD PROBLEM: ${p}`);
    if (problems.length) fail(`${problems.length} forwarder target(s) are not in the Windows 7 export table — add a policy row and an implementation, or the image will fail to load`);
    const lines = [
      ...extraForwards.map((f) => `  ${f.name}=${f.host}.${f.name}`),
      ...extraOrdinals.map((o) => `  ${o.name} @${o.ordinal}`),
    ];
    await writeFile(forwardDef, `EXPORTS\n${lines.join('\n')}\n`, 'utf8');
    log(`generated win7fixups-forward.def: ${extraForwards.length} forwarder(s), ${extraOrdinals.length} ordinal export(s) for re-attributed descriptors`);
  }

  const compiler = findCompiler();
  const built = [];
  if (!compiler) {
    log('no C compiler on PATH (set KIMI_KIT_CC or install MinGW-w64) — generated the .def files, skipped the build');
  } else {
    const out = path.join(OUT_DIR, 'win7fixups.dll');
    const args = [
      // No C runtime at all: a shim that needs api-ms-win-crt-* is not a Win7 shim. The entry is
      // zero because the DLL has nothing to do at attach time; every function here is stateless or
      // initialises through InitOnceExecuteOnce.
      '-shared', '-O2', '-static', '-nostdlib', '-Wl,--entry=0',
      '-D_WIN32_WINNT=0x0601', '-DWINVER=0x0601', '-DNTDDI_VERSION=0x06010000',
      SOURCE, '-o', out,
      ...((extraForwards.length || extraOrdinals.length) ? [path.relative(COMPAT_DIR, forwardDef)] : []),
      '-lshlwapi', '-lkernel32', '-luser32', '-lgdi32', '-ladvapi32',
    ];
    log(`building win7fixups.dll with ${compiler}`);
    const r = spawnSync(compiler, args, { stdio: 'inherit', cwd: COMPAT_DIR });
    if (r.status !== 0) fail(`kit build failed (${compiler} exit ${r.status})`);
    built.push({ file: 'win7fixups.dll', kind: 'implementations', forwards: extraForwards.map((f) => f.name) });

    const empty = path.join(OUT_DIR, '_forwarder-unit.c');
    await writeFile(empty, '/* api-set forwarder unit: the export table is the whole payload */\n', 'utf8');
    for (const def of defs) {
      const dll = path.join(OUT_DIR, `${def.set}.dll`);
      const r = spawnSync(compiler, ['-shared', '-static', empty, def.file, '-o', dll], { stdio: 'inherit', cwd: COMPAT_DIR });
      if (r.status !== 0) fail(`building ${def.set}.dll failed — see compat/README.md for the dlltool fallback`);
      built.push({ file: `${def.set}.dll`, kind: 'forwarder', forwards: def.names });
    }
  }

  // Self-check: the kit must not itself require anything Win7 lacks.
  const problems = [...implementationProblems];
  for (const item of built) {
    const file = path.join(OUT_DIR, item.file);
    if (!(await exists(file))) continue;
    let pe;
    try {
      pe = await PeFile.open(file);
    } catch {
      continue;
    }
    for (const entry of pe.imports()) {
      const dll = entry.dll.toLowerCase();
      if (dll.startsWith('api-ms-win-crt-') || dll === 'ucrtbase.dll' || dll.startsWith('vcruntime')) {
        problems.push(`${item.file} imports ${dll} — the kit would need a VC runtime on the target machine`);
      }
      if (/^api-ms-win-/.test(dll) && !built.some((b) => b.file === `${dll.replace(/\.dll$/, '')}.dll`)) {
        problems.push(`${item.file} imports ${dll}, which the kit does not provide`);
      }
      for (const fn of entry.functions) {
        if (!fn.name) continue;
        const known = table.functions.find((f) => f.name === fn.name);
        if (known && known.strategy !== 'present') problems.push(`${item.file} imports ${fn.name}, which Win7 does not have`);
      }
    }
  }
  for (const p of problems) log(`KIT PROBLEM: ${p}`);

  const manifest = {
    kitVersion: 1,
    builtAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    target: table.target,
    compiler: compiler ?? null,
    scanned: dirs.map((d) => d.replace(/\\/g, '/')),
    files: built.map((b) => ({
      file: b.file,
      kind: b.kind,
      exports: b.file === 'win7fixups.dll'
        ? [...new Set([
            ...table.functions.filter((f) => f.kit === 'win7fixups').map((f) => f.name),
            ...(b.forwards ?? []),
            ...cImplementedNames,
          ])].sort()
        : b.forwards,
    })),
    problems,
  };
  await writeFile(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  log(`kit: ${built.length} file(s) → compat/out/ (manifest.json written)`);
  return { ok: problems.length === 0, built: built.length, problems };
}
