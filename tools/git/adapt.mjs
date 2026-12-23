// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Git for Windows Win7 adaptation module — downloads the pinned upstream PortableGit, applies the
// same subsystem/relink/import-descriptor kit pipeline proven on the desktop package, links a
// Git-specific win7fixups.dll (win7fixups.c + kit-extra.c), stages UCRT locally for ucrt64 binaries,
// and proves import closure before any installer is produced.
import { mkdir, readdir, readFile, writeFile, rm, copyFile } from 'node:fs/promises';
import { existsSync, renameSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fail, log, readJson, sha256File, resolveRepo } from '../lib/fsx.mjs';
import { PeFile, flattenImports } from '../lib/pe.mjs';
import { loadWin7Table } from '../lib/win7table.mjs';
import { loadExports, availableVersions } from '../win7/symbols.mjs';
import { forwarderPlan, emitDefs, collectImports } from '../win7/imports.mjs';
import { shimImage, shimPlan } from '../win7/shimimports.mjs';
import { run as subsystemRun } from '../win7/subsystem.mjs';
import { run as relinkRun } from '../win7/relink.mjs';
import { run as graphRun } from '../win7/graph.mjs';
import { ensureUcrt } from '../vendor/ucrt.mjs';

export const MODULE_DIR = resolveRepo('modules', 'git-for-windows-win7');
const EXTRA_NAMES = [
  'GetEnabledXStateFeatures', 'InitializeContext', 'LocateXStateFeature', 'SetXStateFeaturesMask',
  'D3DCompile', 'D3D12SerializeRootSignature',
];

export async function readModuleConfig() {
  return readJson(path.join(MODULE_DIR, 'config.json'));
}

async function walkFiles(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function find7z() {
  for (const c of ['7z', '7za', path.join(process.env.ProgramFiles || 'C:\\Program Files', '7-Zip', '7z.exe')]) {
    const r = spawnSync(c, ['i'], { stdio: 'ignore', windowsHide: true });
    if (!r.error && r.status === 0) return c;
  }
  fail('7-Zip (7z/7za) is required to unpack PortableGit');
}

function findCompiler() {
  for (const c of [process.env.KIMI_KIT_CC, 'x86_64-w64-mingw32-gcc', 'C:\\Program Files\\w64devkit\\bin\\x86_64-w64-mingw32-gcc.exe'].filter(Boolean)) {
    const r = spawnSync(c, ['--version'], { stdio: 'ignore', windowsHide: true });
    if (!r.error && r.status === 0) return c;
  }
  fail('MinGW-w64 gcc not found (set KIMI_KIT_CC)');
}

async function downloadVerified(url, dest, sha256, size) {
  if (existsSync(dest)) {
    const sha = await sha256File(dest);
    if (sha === sha256) { log(`cached PortableGit sha256 verified: ${sha}`); return dest; }
    await rm(dest, { force: true });
  }
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  const proxy = process.env.https_proxy || process.env.HTTPS_PROXY || process.env.http_proxy || process.env.HTTP_PROXY || null;
  let ok = false;
  if (proxy) {
    ok = spawnSync('curl', ['-fsSL', '--retry', '3', '--connect-timeout', '30', '--proxy', proxy, '-o', tmp, url], { stdio: 'inherit', timeout: 900000, windowsHide: true }).status === 0;
    if (ok) renameSync(tmp, dest);
  }
  if (!ok) {
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      try {
        const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(900000) });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const { Readable } = await import('node:stream');
        const { pipeline } = await import('node:stream/promises');
        const { createWriteStream, renameSync } = await import('node:fs');
        await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
        renameSync(tmp, dest);
        ok = true;
      } catch (error) {
        log(`PortableGit download attempt ${attempt} failed: ${error.message}`);
      }
    }
  }
  if (!ok && existsSync(tmp)) {
    const { renameSync } = await import('node:fs');
    renameSync(tmp, dest);
    ok = true;
  }
  if (!ok) fail(`could not download PortableGit from ${url}`);
  const sha = await sha256File(dest);
  if (sha !== sha256) fail(`PortableGit sha256 mismatch: expected ${sha256}, got ${sha}`);
  if (size && (await import('node:fs')).statSync(dest).size !== size) log(`note: PortableGit size differs from config (${(await import('node:fs')).statSync(dest).size} vs ${size}); sha256 matches`);
  log(`PortableGit sha256 verified: ${sha}`);
  return dest;
}

function cExportedNames(source) {
  const out = new Set();
  for (const m of source.matchAll(/__declspec\s*\(\s*dllexport\s*\)\s*[^;{]*?\b([A-Za-z_]\w*)\s*\(/g)) out.add(m[1]);
  return out;
}

export function checkBinaryPolicy(info, kind, label) {
  const problems = [];
  const dlls = (info.imports ?? []).map((d) => String(d).toLowerCase());
  if (kind === 'forwarder') {
    if (dlls.length > 0 || (info.delayImportCount ?? 0) > 0) {
      problems.push(`${label}: forwarder DLL must have zero imports (found ${dlls.join(', ')}) — compile with -nostdlib so no host CRT startup is linked`);
    }
    if (Number(info.importDirRva) !== 0) {
      problems.push(`${label}: forwarder DLL must declare Import Directory RVA=0 when it has no imports (empty descriptor table otherwise trips strict graph gates)`);
    }
    if ((info.exports ?? []).length === 0 || !(info.exports ?? []).every((e) => e.isForward === true)) {
      problems.push(`${label}: every export of a forwarder DLL must be a PE forwarder string, none code RVAs`);
    }
  } else if (kind === 'kit') {
    const bad = dlls.filter((d) => d.startsWith('api-ms-') || d.startsWith('ext-ms-') || d === 'msvcrt.dll' || d === 'ucrtbase.dll' || d.startsWith('vcruntime'));
    if (bad.length) {
      problems.push(`${label}: kit must import only concrete Win7 system DLLs (not CRT/api-set forwarder modules, avoiding import cycles): ${bad.join(', ')}`);
    }
  } else {
    problems.push(`${label}: unknown binary kind ${kind}`);
  }
  if (Number(info.entryRva) !== 0) {
    problems.push(`${label}: entry RVA must be 0 (never run host-CRT startup on Win7 loader entry)`);
  }
  return { ok: problems.length === 0, problems };
}

function assertKitOrForwarderPe(buf, kind, label) {
  const pe = new PeFile(buf);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const nt = dv.getUint32(0x3c, true);
  const entryRva = dv.getUint32(nt + 24 + 16, true);
  const info = {
    imports: pe.imports().map((i) => i.dll),
    delayImportCount: pe.delayImports().length,
    importDirRva: dv.getUint32(nt + 24 + 112 + 8, true),
    entryRva,
    exports: pe.exportTable().map((e) => ({ name: e.name, isForward: e.forward !== null })),
  };
  const res = checkBinaryPolicy(info, kind, label);
  if (!res.ok) fail(`Git kit binary policy failed: ${res.problems.join('; ')}`);
  return info;
}

async function finalizeForwarderDll(outDll, label) {
  const buf = await readFile(outDll);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const pe = new PeFile(buf);
  if (pe.imports().length === 0) {
    const ddImp = dv.getUint32(0x3c, true) + 24 + 112 + 8;
    dv.setUint32(ddImp, 0, true);
    dv.setUint32(ddImp + 4, 0, true);
    await writeFile(outDll, buf);
  }
  assertKitOrForwarderPe(await readFile(outDll), 'forwarder', label);
}

export function cleanGitConfigText(text) {
  const out = String(text).split(/\r?\n/).map((line) => (/^\s*helper\s*=\s*helper-selector\s*$/.test(line) ? '\thelper =' : line));
  const joined = out.join('\n');
  if (/helper-selector/.test(joined) || !out.some((l) => /^\s*helper\s*=\s*$/.test(l))) {
    throw new Error('failed to clear credential helper-selector in gitconfig');
  }
  return joined;
}

export async function adaptGit(options = {}) {
  const cfg = await readModuleConfig();
  const up = cfg.upstream;
  const srcArchive = await downloadVerified(
    up.url,
    resolveRepo('vendor', 'downloads', up.assetName),
    up.sha256,
    up.size,
  );
  const ucrt = await ensureUcrt();
  const treeDir = path.resolve(options.out || resolveRepo('.cache', 'git-win7', 'tree'));
  await rm(treeDir, { recursive: true, force: true });
  await mkdir(treeDir, { recursive: true });
  const sevenZip = find7z();
  const x = spawnSync(sevenZip, ['x', '-y', `-o${treeDir}`, srcArchive], { stdio: 'inherit', timeout: 300000, windowsHide: true });
  if (x.status !== 0) fail(`7z failed to unpack PortableGit (exit ${x.status})`);

  const table = await loadWin7Table();
  const win7Map = availableVersions().includes('6.1') ? await loadExports('6.1') : new Map();
  if (!win7Map.size) fail('Win7 6.1 export dump not available (run vendor fetch for YY-Thunks)');

  let files = (await walkFiles(treeDir)).filter((f) => /\.(exe|dll)$/i.test(f));
  // 1) Local UCRT deployment next to every PE image that imports CRT api-sets.
  const crtDirs = new Set();
  for (const f of files) {
    try {
      const pe = new PeFile(await readFile(f));
      if (pe.ntHeader.machine !== 'x64') continue;
      const flat = flattenImports([...pe.imports(), ...pe.delayImports()]);
      const needsCrt = [...flat.keys()].some((d) => d.toLowerCase().startsWith('api-ms-win-crt-') || d.toLowerCase() === 'ucrtbase.dll');
      if (needsCrt) crtDirs.add(path.dirname(f));
    } catch {}
  }
  for (const dir of crtDirs) {
    for (const e of ucrt.files) await copyFile(path.join(ucrt.dir, e.name), path.join(dir, e.name));
  }
  log(`staged x64 UCRT locally into ${crtDirs.size} CRT-importing directories`);
  const gitConfigPath = path.join(treeDir, 'etc', 'gitconfig');
  if (existsSync(gitConfigPath)) {
    const gcfg = await readFile(gitConfigPath, 'utf8');
    await writeFile(gitConfigPath, cleanGitConfigText(gcfg), 'utf8');
  }

  // 2) Lower subsystem floor, run in-place relink, then scan needsKit BEFORE descriptor moves.
  await subsystemRun({ _: ['set'], '--dir': treeDir, '--floor': cfg.target.floor });
  await relinkRun({ '--dir': treeDir });
  files = (await walkFiles(treeDir)).filter((f) => /\.(exe|dll)$/i.test(f));
  const { report: preReport } = await collectImports(treeDir, table);
  const shippedOriginalDlls = new Set(
    (await walkFiles(treeDir)).filter((f) => /\.dll$/i.test(f) && !path.basename(f).toLowerCase().startsWith('api-') && !path.basename(f).toLowerCase().startsWith('ext-')).map((f) => path.basename(f).toLowerCase()),
  );

  // 3) Re-attribute unresolvable static & delay descriptors to win7fixups.dll.
  const basePlan = await shimPlan();
  const extraPolicy = [
    { name: 'GetEnabledXStateFeatures', host: 'kernel32', kit: 'win7fixups', strategy: 'emulate' },
    { name: 'InitializeContext', host: 'kernel32', kit: 'win7fixups', strategy: 'emulate' },
    { name: 'LocateXStateFeature', host: 'kernel32', kit: 'win7fixups', strategy: 'emulate' },
    { name: 'SetXStateFeaturesMask', host: 'kernel32', kit: 'win7fixups', strategy: 'emulate' },
    { name: 'D3DCompile', host: 'd3dcompiler_47', kit: 'win7fixups', strategy: 'emulate' },
    { name: 'D3D12SerializeRootSignature', host: 'd3d12', kit: 'win7fixups', strategy: 'emulate' },
  ];
  const policyRows = [...table.functions, ...extraPolicy];
  const byDllPlan = new Map(basePlan.map((p) => [p.dll.toLowerCase(), { ...p, names: [...new Set(p.names)] }]));
  const mergePlan = (dll, names) => {
    const key = dll.toLowerCase();
    const cur = byDllPlan.get(key) ?? { dll: key, names: [], target: 'win7fixups' };
    cur.names = [...new Set([...cur.names, ...names])];
    byDllPlan.set(key, cur);
  };
  mergePlan('kernel32.dll', ['GetEnabledXStateFeatures', 'InitializeContext', 'LocateXStateFeature', 'SetXStateFeaturesMask']);
  mergePlan('d3dcompiler_47.dll', ['D3DCompile']);
  mergePlan('d3d12.dll', ['D3D12SerializeRootSignature']);

  const plan = [...byDllPlan.values()];

  const shipped = new Set(files.map((f) => path.basename(f).toLowerCase()));
  const shimOptions = { win7: win7Map, policyRows, shipped };
  const forwards = new Map();
  const ordinals = new Map();
  let movedImports = 0;
  for (const file of files) {
    const r = await shimImage(file, plan, shimOptions);
    movedImports += r.changed ?? 0;
    for (const f of r.forwards ?? []) {
      const prev = forwards.get(f.name);
      if (prev && prev.host !== f.host) fail(`${path.basename(file)}: ${f.name} wants two forward hosts (${prev.host}, ${f.host})`);
      forwards.set(f.name, f);
    }
    for (const o of r.ordinals ?? []) ordinals.set(`${o.name}@${o.ordinal}`, o);
    for (const p of r.problems ?? []) fail(`${file}: shim self-check failed: ${p}`);
  }
  log(`shimmed ${movedImports} import(s) onto ${cfg.target.kitName}`);

  // 4) Build Git-specific kit: win7fixups.c + kit-extra.c + forwards.
  const kitDir = path.resolve(options.kitOut || resolveRepo('.cache', 'git-win7', 'kit'));
  await rm(kitDir, { recursive: true, force: true });
  await mkdir(kitDir, { recursive: true });
  const mainSrc = await readFile(resolveRepo('compat', 'src', 'win7fixups.c'), 'utf8');
  const extraSrc = await readFile(path.join(MODULE_DIR, 'kit-extra.c'), 'utf8');
  const cImpl = new Set([...cExportedNames(mainSrc), ...cExportedNames(extraSrc)]);
  for (const n of EXTRA_NAMES) if (!cImpl.has(n)) fail(`kit-extra.c does not export expected ${n}`);

  const findWin7Host = (name, preferredHost) => {
    const pref = String(preferredHost || '').toLowerCase().replace(/\.dll$/, '');
    if (pref && win7Map.get(`${pref}.dll`)?.has(name)) return pref;
    for (const [dll, set] of win7Map) if (set.has(name) && !dll.startsWith('api-ms-') && !dll.startsWith('ext-ms-')) return dll.replace(/\.dll$/, '');
    for (const [dll, set] of win7Map) if (set.has(name)) return dll.replace(/\.dll$/, '');
    return null;
  };

  const defLines = [];
  const seenDef = new Set();
  for (const f of forwards.values()) {
    if (cImpl.has(f.name) || seenDef.has(f.name)) continue;
    if (!findWin7Host(f.name, f.host)) fail(`kit forward target ${f.host}!${f.name} is not in the Win7 export table`);
    seenDef.add(f.name);
    const host = String(f.host).toLowerCase().replace(/\.dll$/, '');
    defLines.push(`  ${f.name}=${host}.${f.name}`);
  }
  for (const o of ordinals.values()) {
    if (cImpl.has(o.name) && !seenDef.has(`${o.name}@`)) defLines.push(`  ${o.name} @${o.ordinal}`);
  }
  const forwardDef = path.join(kitDir, 'win7fixups-forward.def');
  if (defLines.length) await writeFile(forwardDef, `EXPORTS\n${defLines.join('\n')}\n`, 'utf8');

  const compiler = findCompiler();
  const kitOutDll = path.join(kitDir, cfg.target.kitName);
  const args = [
    '-shared', '-O2', '-static', '-nostdlib', '-Wl,--entry=0', '-Wl,--no-insert-timestamp', '-Wl,--image-base,0x180000000',
    '-D_WIN32_WINNT=0x0601', '-DWINVER=0x0601', '-DNTDDI_VERSION=0x06010000',
    resolveRepo('compat', 'src', 'win7fixups.c'),
    path.join(MODULE_DIR, 'kit-extra.c'),
    '-o', kitOutDll,
    ...(defLines.length ? [path.relative(resolveRepo('compat'), forwardDef)] : []),
    '-lshlwapi', '-lkernel32', '-luser32', '-lgdi32', '-ladvapi32',
  ];
  const kc = spawnSync(compiler, args, { stdio: 'inherit', cwd: resolveRepo('compat'), timeout: 180000, windowsHide: true });
  if (kc.status !== 0) fail(`building Git win7fixups.dll failed (gcc exit ${kc.status})`);
  assertKitOrForwarderPe(await readFile(kitOutDll), 'kit', cfg.target.kitName);
  const kitExports = new Set((await PeFile.open(kitOutDll)).exportTable().map((x) => x.name));

  // 4b) Any remaining import naming an api-set module not on Win7 gets a local forwarder DLL whose
  //     exports forward either to kit (if kit really exports it) or directly to the Win7 host DLL.
  const remainingDllSyms = new Map();
  for (const f of files) {
    const pe = new PeFile(await readFile(f));
    if (pe.ntHeader.machine !== 'x64') continue;
    const flat = flattenImports([...pe.imports(), ...pe.delayImports()]);
    for (const [d, syms] of flat) {
      const dl = String(d).toLowerCase();
      if (dl.endsWith('.exe') || dl === cfg.target.kitName.toLowerCase()) continue;
      if (shippedOriginalDlls.has(dl) || dl.startsWith('api-ms-win-crt-') || dl === 'ucrtbase.dll' || dl.startsWith('vcruntime')) continue;
      if (win7Map.has(dl) && [...syms].every((n) => win7Map.get(dl).has(n) || String(n).startsWith('#'))) continue;
      if (!remainingDllSyms.has(dl)) remainingDllSyms.set(dl, new Set());
      for (const n of syms) remainingDllSyms.get(dl).add(String(n));
    }
  }
  const forwarderDlls = [];
  const fwdDir = path.join(kitDir, 'forwarders');
  await mkdir(fwdDir, { recursive: true });
  const emptyC = path.join(kitDir, '_forwarder-unit.c');
  await writeFile(emptyC, '/* forwarder unit */\n', 'utf8');
  for (const [dl, syms] of [...remainingDllSyms.entries()].sort()) {
    const lines = [];
    for (const name of [...syms].sort()) {
      if (name.startsWith('#')) continue;
      if (kitExports.has(name)) lines.push(`  ${name}=win7fixups.${name}`);
      else {
        const host = findWin7Host(name);
        if (!host) fail(`forwarder ${dl} symbol ${name} cannot be resolved on Win7`);
        lines.push(`  ${name}=${host}.${name}`);
      }
    }
    const defFile = path.join(fwdDir, `${dl.replace(/\.dll$/, '')}.def`);
    await writeFile(defFile, `EXPORTS\n${lines.join('\n')}\n`, 'utf8');
    const outDll = path.join(fwdDir, dl);
    const r = spawnSync(compiler, ['-shared', '-static', '-nostdlib', '-Wl,--entry=0', '-Wl,--no-insert-timestamp', '-Wl,--image-base,0x180000000', emptyC, defFile, '-o', outDll], { stdio: 'inherit', cwd: resolveRepo('compat'), timeout: 120000, windowsHide: true });
    if (r.status !== 0) fail(`building forwarder ${dl} failed`);
    await finalizeForwarderDll(outDll, dl);
    forwarderDlls.push(dl);
  }
  const fwdSet = new Set(forwarderDlls.map((d) => d.toLowerCase()));

  // 5) Stage kit and forwarder DLLs next to every image that asks for them.
  const neededKitDirs = new Set();
  const perDllDirs = new Map();
  for (const f of files) {
    const pe = new PeFile(await readFile(f));
    if (pe.ntHeader.machine !== 'x64') continue;
    const flat = flattenImports([...pe.imports(), ...pe.delayImports()]);
    const dlNames = [...flat.keys()].map((x) => String(x).toLowerCase());
    if (dlNames.includes(cfg.target.kitName.toLowerCase())) neededKitDirs.add(path.dirname(f));
    for (const dl of dlNames) {
      if (!fwdSet.has(dl)) continue;
      if (!perDllDirs.has(dl)) perDllDirs.set(dl, new Set());
      perDllDirs.get(dl).add(path.dirname(f));
      neededKitDirs.add(path.dirname(f));
    }
  }
  for (const sub of ['.', 'cmd', 'bin', path.join('usr', 'bin'), path.join('ucrt64', 'bin'), path.join('ucrt64', 'libexec', 'git-core')]) {
    neededKitDirs.add(path.join(treeDir, sub));
  }
  let stagedCount = 0;
  for (const dir of neededKitDirs) {
    await mkdir(dir, { recursive: true });
    await copyFile(kitOutDll, path.join(dir, cfg.target.kitName));
    stagedCount++;
  }
  for (const [dl, dirs] of perDllDirs) {
    for (const dir of dirs) { await copyFile(path.join(fwdDir, dl), path.join(dir, dl)); stagedCount++; }
  }
  log(`staged kit and ${forwarderDlls.length} api-set forwarder DLL(s) into directories`);
  // 6) Gate: 0 unhandled and import graph 0 unresolved from every entry.
  const { report: postReport } = await collectImports(treeDir, table);
  const g = await graphRun({
    '--root': treeDir,
    '--known-open': false,
    '--entry': cfg.target.entryImages,
    '--report-only': true,
  });
  const summary = {
    upstream: { tag: up.tag, version: up.version, sha256: up.sha256 },
    unhandled: postReport.unhandled,
    graphOk: g.ok,
    graphProblems: g.problems,
    movedImports,
    kitForwardDefs: defLines.length,
    forwarderDlls,
    crtDirsStaged: crtDirs.size,
  };
  await writeFile(resolveRepo('reports', 'git-win7.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  if (postReport.unhandled.length || !g.ok) {
    fail(`Git Win7 adaptation gates failed: ${postReport.unhandled.length} unhandled import(s), graph problems=${g.problems}`);
  }
  log(`Git Win7 adaptation gates PASSED: 0 unhandled imports, graph 0 unresolved across ${cfg.target.entryImages.length} entry images`);
  return { ok: true, treeDir, summary };
}

export async function run(argv) {
  return adaptGit({ out: argv['--out'], kitOut: argv['--kit-out'] });
}
