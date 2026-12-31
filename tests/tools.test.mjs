// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Tests for the tools themselves (dependency-free: node:test). The series, the overlay rules and
// the PE reader are the parts that must not silently break — this file covers them without needing
// a network or an upstream checkout.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { after } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { expandSteps } from '../tools/build/run.mjs';
import { zipExtract } from '../tools/lib/zip.mjs';
import { run as packageManifest } from '../tools/package/manifest.mjs';
import { findAsar, readAsarFile, readAsarIndex } from '../tools/lib/asar.mjs';
import { lintPatch, parsePatch, TOPICS } from '../tools/lib/patchset.mjs';
import { PeFile } from '../tools/lib/pe.mjs';
import { verifyImplementations } from '../tools/kit/build.mjs';
import { loadWin7Table } from '../tools/lib/win7table.mjs';
import { forwarderPlan } from '../tools/win7/imports.mjs';

const testTempDirs = new Set();
function tempDir(prefix) {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  testTempDirs.add(dir);
  return dir;
}
after(() => {
  for (const dir of testTempDirs) rmSync(dir, { recursive: true, force: true });
});
import { shimImage } from '../tools/win7/shimimports.mjs';

function patchText({ subject = '00-edition/0001: example change', body = 'Why this exists and what it must not grow into.' } = {}) {
  return [
    'From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001',
    'From: t <t@invalid>',
    'Date: Mon, 21 Dec 2026 00:00:00 +0000',
    `Subject: [PATCH] ${subject}`,
    '',
    body,
    '',
    'Upstream: not-required',
    'Topic: 00-edition',
    'Risk: low',
    'Verified: 2026-12-21 9d2c7ea',
    '---',
    ' files/changed.ts | 1 +',
    ' 1 file changed, 1 insertion(+)',
    '',
    'diff --git a/files/changed.ts b/files/changed.ts',
    'index 1111111..2222222 100644',
    '--- a/files/changed.ts',
    '+++ b/files/changed.ts',
    '@@ -0,0 +1 @@',
    '+export const x = 1;',
    '-- ',
    '2.56.0',
    '',
  ].join('\n');
}

test('a well-formed patch parses (including a folded Subject) and passes the contract', async () => {
  const { mkdir, rm, writeFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { PATCHES_DIR } = await import('../tools/lib/paths.mjs');
  const rel = '00-edition/0001-test-fixture.patch';
  const dir = path.join(PATCHES_DIR, '00-edition');
  await mkdir(dir, { recursive: true });
  const long = 'keep the series small and every anchor named explicitly';  // 60 chars: git folds the header
  await writeFile(path.join(PATCHES_DIR, rel), patchText({ subject: `00-edition/0001: ${long}` }), 'utf8');
  try {
    const parsed = await parsePatch(rel);
    assert.equal(parsed.subject, `00-edition/0001: ${long}`, 'the folded Subject must unfold');
    assert.deepEqual(parsed.files, ['files/changed.ts']);
    assert.equal(parsed.trailers.Upstream, 'not-required');
    assert.equal(parsed.trailers.Verified, '2026-12-21 9d2c7ea');
    const findings = lintPatch(parsed);
    assert.deepEqual(findings.filter((f) => f.level === 'error'), [], JSON.stringify(findings));
  } finally {
    await rm(path.join(PATCHES_DIR, rel), { force: true });
  }
});

test('the contract rejects a patch without trailers or with a wrong subject', () => {
  const findings = lintPatch({
    relPath: '10-win7/0007-bad.patch',
    subject: 'fix windows 7 thing',
    body: 'short',
    trailers: {},
    files: [],
    diffLines: 0,
  });
  const messages = findings.map((f) => f.message).join('\n');
  assert.match(messages, /subject must start with/);
  assert.match(messages, /missing "Upstream:"/);
  assert.match(messages, /Topic: 10-win7/);
  assert.match(messages, /body must state why/);
  assert.match(messages, /contains no diff/);
});

test('unknown topics are rejected so series ordering stays meaningful', () => {
  assert.ok(TOPICS['00-edition'] && TOPICS['10-win7'] && TOPICS['20-build']);
  const findings = lintPatch({
    relPath: '99-mystery/0001-x.patch',
    subject: '99-mystery/0001: x',
    body: 'long enough body to pass the rationale check',
    trailers: { Upstream: 'not-required', Topic: '99-mystery', Verified: '2026-12-21' },
    files: ['a/b.ts'],
    diffLines: 3,
  });
  assert.ok(findings.some((f) => f.message.includes('unknown topic')));
});

test('a patch may not create companion/ files (that is overlay work)', () => {
  const findings = lintPatch({
    relPath: '00-edition/0002-add-companion-file.patch',
    subject: '00-edition/0002: add companion file',
    body: 'long enough body to pass the rationale check',
    trailers: { Upstream: 'not-required', Topic: '00-edition', Verified: '2026-12-21' },
    files: ['companion/edition/edition.json'],
    diffLines: 5,
  });
  assert.ok(findings.some((f) => f.message.includes('added by overlay')));
});

test('config/win7-missing.json is consistent with compat/src', async () => {
  const table = await loadWin7Table();
  assert.ok(table.functions.length >= 15, 'the table is the release contract; it must not shrink to nothing');
  const problems = await verifyImplementations(table);
  assert.deepEqual(problems, [], problems.join(' '));
  for (const row of table.functions) {
    if (row.kit !== 'none' && row.strategy !== 'present') {
      assert.ok(['emulate', 'fallback', 'fail-open', 'forward'].includes(row.strategy), row.name);
    }
  }
});

test('forwarderPlan groups imported symbols by the api-set that actually requests them', () => {
  const plan = forwarderPlan({
    needsKit: [
      { name: 'WaitOnAddress', host: 'api-ms-win-core-synch-l1-2-0.dll' },
      { name: 'WakeByAddressAll', host: 'api-ms-win-core-synch-l1-2-0.dll' },
      { name: 'GetSystemTimePreciseAsFileTime', host: 'kernel32.dll' },
    ],
  });
  assert.deepEqual(plan, [{ set: 'api-ms-win-core-synch-l1-2-0', names: ['WaitOnAddress', 'WakeByAddressAll'] }]);
});

test('the PE reader handles a real PE on this machine', async (t) => {
  const path = await import('node:path');
  const candidate = path.join(process.execPath);
  const pe = await PeFile.open(candidate);
  if (!pe.isPe) {
    t.skip('not a Windows host');
    return;
  }
  const imports = pe.imports();
  assert.ok(imports.length > 3, 'expected several import descriptors');
  const kernel = imports.find((i) => i.dll.toLowerCase() === 'kernel32.dll');
  assert.ok(kernel && kernel.functions.some((f) => f.name === 'GetProcAddress'), 'GetProcAddress is imported by everything');
  const names = new Set(imports.flatMap((i) => i.functions.map((f) => f.name).filter(Boolean)));
  // the exact Win7 blockers this project exists for, if this Node build is new enough to have them
  if (names.has('WaitOnAddress')) assert.ok(names.has('WakeByAddressSingle'));
});

test('a re-attributed descriptor keeps every import slot where the image put it', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const nodePath = await import('node:path');
  const { shimImage } = await import('../tools/win7/shimimports.mjs');
  const fixture = nodePath.resolve('compat/out/kit-smoke.exe');
  if (!fs.existsSync(fixture)) {
    t.skip('run `make kit` first');
    return;
  }
  const dir = tempDir('kimi-shim-');
  const file = nodePath.join(dir, 'kit-smoke.exe');
  fs.copyFileSync(fixture, file);
  // The image's code calls through fixed addresses in the ImportAddressTable; a rewrite that moves an
  // array, or shifts one entry inside it, changes which function a call site reaches.
  const slotsOf = (imports) => new Map(imports.flatMap((d) => d.functions.map((f, k) => [d.iatRva + k * 8, f.name ?? `#${f.ordinal}`])));
  const before = new PeFile(fs.readFileSync(file), file);
  assert.equal(before.ntHeader.magic, 'PE32+', 'the fixture has to be a 64-bit image for these offsets');
  const beforeSlots = slotsOf(before.imports());
  assert.ok(beforeSlots.size > 10, 'the fixture must import enough to be a test');

  const result = await shimImage(file, [{ dll: 'kernel32.dll', names: ['Sleep'], target: 'win7fixups' }], {});
  const kernel32 = before.imports().find((d) => d.dll.toLowerCase() === 'kernel32.dll');
  assert.equal(result.changed, 1, `the gap import was not re-attributed: ${result.reason ?? 'ok'}`);
  assert.deepEqual(result.problems, [], 'the rewrite must verify itself');
  assert.equal(result.forwards.length, kernel32.functions.length - 1, 'every other name of that descriptor needs a forwarder');

  const after = new PeFile(fs.readFileSync(file), file);
  assert.deepEqual(slotsOf(after.imports()), beforeSlots, 'a slot that resolved to a name must still resolve to it');
  const modules = after.imports().map((d) => d.dll.toLowerCase());
  assert.ok(modules.includes('win7fixups.dll') && !modules.includes('kernel32.dll'), 'the descriptor is asked of the kit now');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a forwarded export is read as a forward, not as a name', async (t) => {
  const fs = await import('node:fs');
  const nodePath = await import('node:path');
  // The fixture has to be something the pipeline always produces when it runs, not a file that only
  // appears if some scan input happened to ask for it (that is what made this test skip before).
  // win7fixups.dll is that artifact: whenever import descriptors were re-attributed, its exports
  // include forwards - "name=host.name" - which is exactly what exportTable() must read as a
  // forward, not as a name. Measured on Windows 11: the system's own api-set stub paths are not
  // files at all (the loader resolves api-sets from a schema), so they cannot be a fixture.
  const kit = nodePath.resolve('compat/out/win7fixups.dll');
  if (!fs.existsSync(kit)) {
    t.skip('run the kit build first - the fixture is the kit we build');
    return;
  }
  const table = new PeFile(fs.readFileSync(kit), kit).exportTable();
  assert.ok(table.length, 'the kit exports something');
  const forwarders = table.filter((e) => e.forward);
  if (!forwarders.length) {
    // A kit built before anything was re-attributed has only implementations. Two things are still
    // worth asserting here, and they are exactly what a wrong parser would break: the count is real,
    // and no forward is invented where the file has none. The forward shape itself is checked when a
    // build has produced forwards (any build that re-attributes an import descriptor does).
    assert.ok(table.every((e) => !e.forward), 'the parser invented forwards where the export table has none');
    t.skip('this kit has no forwarded exports (nothing re-attributed yet) - forward shape covered after a full build');
    return;
  }
  for (const e of forwarders) {
    assert.ok(e.forward.dll && e.forward.symbol, `forward of ${e.name} must name a module and a function`);
    assert.ok(!e.name.includes('.'), `the export name is ${e.name}, not the forward string`);
  }
});

test('the load chain follows a forwarder to what it points at', async () => {
  const { resolveChain } = await import('../tools/win7/graph.mjs');
  const index = new Map([
    ['app.exe', { imports: [{ dll: 'kit.dll', names: ['Sleep', 'MadeUp'] }], exports: new Map(), importDirRva: 0 }],
    ['kit.dll', {
      imports: [],
      // one forwarder to a real Windows 7 API, one to a name the OS does not have
      exports: new Map([
        ['Sleep', { dll: 'kernel32', symbol: 'Sleep' }],
        ['MadeUp', { dll: 'kernel32', symbol: 'MadeUp' }],
      ]),
      importDirRva: 0,
    }],
  ]);
  const win7 = new Map([['kernel32.dll', new Set(['Sleep'])]]);
  const result = await resolveChain({ root: '.', entry: 'app.exe', index, win7 });
  assert.deepEqual(result.unresolved.map((u) => [u.name, u.kind]), [['MadeUp', 'forward-not-on-windows-7']]);
  assert.deepEqual(result.unresolved[0].chain, ['app.exe', 'kit.dll', 'kernel32.dll']);
});

test('a forwarder is only emitted for a name the target module really exports on Windows 7', async (t) => {
  const { availableVersions } = await import('../tools/win7/symbols.mjs');
  if (!availableVersions().includes('6.1')) {
    t.skip('run `make vendor` to fetch the export dumps');
    return;
  }
  const { checkForwardTargets } = await import('../tools/kit/build.mjs');
  const problems = await checkForwardTargets([
    { name: 'Sleep', host: 'kernel32.dll' },
    { name: 'GetSystemTimePreciseAsFileTime', host: 'kernel32.dll' },
    { name: 'Whatever', host: 'bcryptprimitives.dll' },
  ]);
  assert.deepEqual(problems.map((p) => p.split(':')[0]), ['GetSystemTimePreciseAsFileTime', 'Whatever']);
});

test('the export-dump parser reads a real Windows 7 table when vendor data is present', async (t) => {
  const { availableVersions, loadExports } = await import('../tools/win7/symbols.mjs');
  if (!availableVersions().includes('6.1')) {
    t.skip('run `make vendor` to fetch the export dumps');
    return;
  }
  const win7 = await loadExports('6.1');
  assert.ok(win7.has('kernel32.dll'), 'kernel32 must be in the Windows 7 dump');
  assert.ok(win7.get('kernel32.dll').has('WaitForSingleObjectEx'));
  assert.ok(!win7.get('kernel32.dll').has('WaitOnAddress'), 'the classic Win7 gap must be absent');
  assert.ok(![...win7.keys()].some((dll) => dll === 'api-ms-win-core-synch-l1-2-0.dll'), 'that api-set does not exist on Win7');
  const problems = await (await import('../tools/win7/symbols.mjs')).run({}).then(() => []);
  assert.deepEqual(problems, []);
});

test('a whole DLL that Win7 lacks also gets a forwarder (bcryptprimitives case)', () => {
  const plan = forwarderPlan({
    needsKit: [{ name: 'ProcessPrng', host: 'bcryptprimitives.dll' }],
    absentDlls: ['bcryptprimitives.dll'],
  });
  assert.deepEqual(plan, [{ set: 'bcryptprimitives', names: ['ProcessPrng'] }]);
});

test('the upstream-sync gate encodes both CI rules', async () => {
  const { decide } = await import('../tools/ci/upstream-gate.mjs');
  const pin = 'kimi-code-desktop@1.8.0-canary.20261221034113-9d2c7ea';
  const newer = 'kimi-code-desktop@1.8.0-canary.20261222034113-abcdefg';

  assert.equal(decide({ newest: pin, pin, headSha: 'a', previous: null }).run, false, 'nothing new upstream');
  assert.equal(decide({ newest: pin, pin, headSha: 'a', previous: { conclusion: 'failure', headSha: 'a' } }).run, false);

  const allowed = decide({ newest: newer, pin, headSha: 'a', previous: null });
  assert.equal(allowed.run, true, 'a new upstream release runs');
  assert.equal(allowed.reason, 'new-upstream-release-available');

  assert.equal(
    decide({ newest: newer, pin, headSha: 'a', previous: { conclusion: 'failure', headSha: 'a' } }).run,
    false,
    'the previous run failed and nothing was committed since',
  );
  assert.equal(
    decide({ newest: newer, pin, headSha: 'b', previous: { conclusion: 'failure', headSha: 'a' } }).run,
    true,
    'a new commit re-arms the job',
  );
  assert.equal(
    decide({ newest: newer, pin, headSha: 'b', previous: { conclusion: 'success', headSha: 'b' } }).run,
    true,
    'a prior success never suppresses',
  );
});


test('a build recipe can reuse another one, and nothing runs in work/ before the install', () => {
  // The reason this is tested: `work prepare` re-rolls the tree, so node_modules is gone. A recipe
  // that assumes an install happened fails inside an upstream script with ERR_MODULE_NOT_FOUND,
  // which reads like an upstream breakage rather than a missing step of ours.
  const config = {
    recipes: {
      leaf: [{ cwd: 'work', cmd: ['pnpm', 'install'] }],
      mid: [{ uses: 'leaf' }, { cwd: 'work', cmd: ['pnpm', 'run', 'build:packages'] }],
      top: [{ uses: 'mid' }, { cwd: '.', cmd: ['node', 'gate.mjs'] }],
      loop: [{ uses: 'other' }],
      other: [{ uses: 'loop' }],
    },
  };
  assert.deepEqual(
    expandSteps(config, 'top').map((step) => step.cmd.join(' ')),
    ['pnpm install', 'pnpm run build:packages', 'node gate.mjs'],
  );
  assert.throws(() => expandSteps(config, 'loop'), /build recipe cycle: loop -> other -> loop/);
  assert.throws(() => expandSteps(config, 'missing'), /unknown build recipe "missing"/);

  const real = JSON.parse(readFileSync(new URL('../config/build.json', import.meta.url), 'utf8'));
  for (const name of ['app', 'dist']) {
    const steps = expandSteps(real, name);
    const install = steps.findIndex((step) => step.cmd?.[0] === 'pnpm' && step.cmd[1] === 'install');
    assert.ok(install >= 0, `recipe ${name} has to install the workspace before anything else`);
    const earlier = steps.findIndex((step, index) => index < install && String(step.cwd).startsWith('work'));
    assert.equal(earlier, -1, `recipe ${name} touches work/ at step ${earlier}, before the install`);
  }
});


test('the zip reader extracts what a vendor artifact pins, and refuses to step outside the target', () => {
  // Built here rather than downloaded: the point is the parser (local header vs central directory,
  // stored and deflate, unsafe paths), and a fixture costs nothing to keep correct.
  const dir = tempDir('kimi-zip-');
  try {
    const stored = Buffer.from('objs/x64/YY_Thunks_for_Win7.obj\0', 'utf8');
    const text = 'export table\n'.repeat(40); // deflate: the real archives are mostly tables
    const zip = zipFixture([
      { name: 'objs/', method: 0, data: Buffer.alloc(0), directory: true },
      { name: 'objs/x64/YY_Thunks_for_Win7.obj', method: 0, data: stored },
      { name: 'Config/x64/6.1.7600.txt', method: 8, data: Buffer.from(text, 'utf8') },
      { name: '../escape.txt', method: 0, data: Buffer.from('nope', 'utf8') },
    ]);
    const out = path.join(dir, 'vendor');
    const result = zipExtract(zip, out, ['objs/x64/YY_Thunks_for_Win7.obj', 'Config/x64/6.1.7600.txt', 'YY.Depends.Analyzer.exe', '../escape.txt']);
    assert.deepEqual(result.extracted.sort(), ['Config/x64/6.1.7600.txt', 'objs/x64/YY_Thunks_for_Win7.obj']);
    assert.deepEqual(readFileSync(path.join(out, 'objs/x64/YY_Thunks_for_Win7.obj')), stored, 'stored entry bytes');
    assert.equal(readFileSync(path.join(out, 'Config/x64/6.1.7600.txt'), 'utf8'), text, 'deflate entry bytes');
    assert.ok(result.missing.includes('YY.Depends.Analyzer.exe'), 'a pinned name that moved is reported');
    assert.ok(result.missing.some((m) => m.startsWith('../escape.txt')), 'zip-slip never writes outside the target');
    assert.ok(!existsSync(path.join(dir, 'escape.txt')), 'and really did not write it');
    assert.deepEqual(result.names, ['objs/', 'objs/x64/YY_Thunks_for_Win7.obj', 'Config/x64/6.1.7600.txt', '../escape.txt'], 'the entry list is what makes the next fix obvious');
    // The manifest pins `Config/x64/` as a prefix because tools/win7/symbols.mjs reads that whole
    // directory; naming each file would have to change every time YY-Thunks adds a Windows version.
    const viaPrefix = zipExtract(zip, path.join(out, 'prefix'), ['objs/', 'Config/x64/']);
    assert.deepEqual(viaPrefix.extracted, ['objs/x64/YY_Thunks_for_Win7.obj', 'Config/x64/6.1.7600.txt']);
    assert.equal(readFileSync(path.join(out, 'prefix/Config/x64/6.1.7600.txt'), 'utf8'), text);
    assert.deepEqual(viaPrefix.missing, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Smallest writer that produces what the reader is expected to parse. */
function zipFixture(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = entry.directory ? Buffer.alloc(0) : entry.data;
    const comp = entry.method === 8 ? zlib.deflateRawSync(raw) : raw;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(entry.method, 8);
    head.writeUInt32LE(0, 14); // crc: this reader takes sizes from the central directory
    head.writeUInt32LE(comp.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(name.length, 26);
    local.push(head, name, comp);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0x0800, 8);
    record.writeUInt16LE(entry.method, 10);
    record.writeUInt32LE(0, 16);
    record.writeUInt32LE(comp.length, 20);
    record.writeUInt32LE(raw.length, 24);
    record.writeUInt16LE(name.length, 28);
    if (entry.directory) record.writeUInt32LE(0x10, 38);
    record.writeUInt32LE(offset, 42);
    central.push(record, name);
    offset += head.length + name.length + comp.length;
  }
  const body = Buffer.concat(local);
  const directory = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(directory.length, 12);
  eocd.writeUInt32LE(body.length, 16);
  const zip = Buffer.concat([body, directory, eocd]);
  const file = path.join(tempDir('kimi-zip-src-'), 'a.zip');
  writeFileSync(file, zip);
  return file;
}


test('the asar reader finds the index and the block area the way electron-builder writes them', () => {
  // This parser is what `package check` trusts when it says the shipped installer contains the UI.
  // The header layout is copied from a real archive: [4][outer][inner][jsonLen][json, padded][blocks].
  const dir = tempDir('kimi-asar-');
  try {
    const files = [
      { name: 'package.json', text: '{"name":"kimi-code-app","main":"out/main.cjs"}' },
      { name: 'out/main.cjs', text: 'require("./chunk-1.cjs");\n' },
      { name: 'out/chunk-1.cjs', text: 'x'.repeat(4096) + 'THIN' },
    ];
    const blocks = [];
    const header = { files: {} };
    for (const f of files) {
      const buf = Buffer.from(f.text, 'utf8');
      let node = header.files;
      const parts = f.name.split('/');
      for (let i = 0; i < parts.length - 1; i += 1) {
        node[parts[i]] ??= { files: {} };
        node = node[parts[i]].files;
      }
      node[parts.at(-1)] = {
        size: buf.length,
        offset: String(blocks.reduce((n, b) => n + b.length, 0)),
        integrity: { algorithm: 'SHA256', hash: crypto.createHash('sha256').update(buf).digest('hex') },
      };
      blocks.push(buf);
    }
    header.files['side-by-side.win7fixups.marker'] = { size: 0, unpacked: true };
    // A third-party package that happens to have its own out/ directory must not be swept in by the
    // application's `archive:out/` prefix - otherwise someone else's code decides whether our gate passes.
    header.files.node_modules = { files: { dep: { files: { out: { files: { 'x.cjs': { size: 1, offset: '0' } } } } } } };

    const json = Buffer.from(JSON.stringify(header), 'utf8');
    const align = (n) => (n + 3) & ~3;
    const inner = 4 + align(json.length);
    const outer = 4 + inner;
    const head = Buffer.alloc(16);
    head.writeUInt32LE(4, 0);
    head.writeUInt32LE(outer, 4);
    head.writeUInt32LE(inner, 8);
    head.writeUInt32LE(json.length, 12);
    const padding = Buffer.alloc(align(json.length) - json.length);
    const archive = path.join(dir, 'app.asar');
    writeFileSync(archive, Buffer.concat([head, json, padding, ...blocks]));

    const index = readAsarIndex(archive);
    assert.equal(index.files.size, 5, 'nested entries are flattened with / separators (4 ours + the decoy)');
    assert.equal(index.blocksOffset, 16 + align(json.length), 'the block area starts after the padded header');
    assert.deepEqual(findAsar(index, 'main.cjs'), ['out/main.cjs'], 'a bare name finds it by suffix');
    assert.deepEqual(findAsar(index, 'out/'), ['out/main.cjs', 'out/chunk-1.cjs'], 'a prefix lists the application directory, anchored at the archive root');
    for (const f of files) {
      const buf = readAsarFile(archive, index, f.name);
      assert.equal(buf.length, index.files.get(f.name).size);
      assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), index.files.get(f.name).sha256, `${f.name} bytes match the recorded hash`);
    }
    assert.equal(index.files.get('side-by-side.win7fixups.marker').offset, null, 'unpacked entries have no block range');

    const notAsar = path.join(dir, 'nope.asar');
    writeFileSync(notAsar, Buffer.from('MZ...not an archive'));
    assert.throws(() => readAsarIndex(notAsar), /not an asar archive/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test('the package manifest reports exactly the files that differ between two trees', async () => {
  // The claim this defends: "two builds of the same recipe produced the same package". Comparing
  // directory copies is not a proof (a Windows cp -r silently drops hard links); comparing a
  // fingerprint of every file is.
  const dir = tempDir('kimi-manifest-');
  try {
    const a = path.join(dir, 'treeA');
    const b = path.join(dir, 'treeB');
    mkdirSync(path.join(a, 'resources'), { recursive: true });
    mkdirSync(path.join(b, 'resources'), { recursive: true });
    writeFileSync(path.join(a, 'same.cjs'), 'one');
    writeFileSync(path.join(a, 'resources', 'only-a.dll'), 'two');
    writeFileSync(path.join(b, 'same.cjs'), 'ONE');
    writeFileSync(path.join(b, 'resources', 'only-b.node'), 'three');
    const ma = path.join(dir, 'a.json');
    const mb = path.join(dir, 'b.json');
    const w1 = await packageManifest({ _: ['write'], '--dir': a, '--out': ma });
    assert.equal(w1.files, 2);
    await packageManifest({ _: ['write'], '--dir': b, '--out': mb });
    const diff = await packageManifest({ _: ['compare'], '--a': ma, '--b': mb });
    assert.equal(diff.identical, false);
    assert.deepEqual(diff.changed, ['same.cjs']);
    assert.deepEqual(diff.onlyA, ['resources/only-a.dll']);
    assert.deepEqual(diff.onlyB, ['resources/only-b.node']);
    const same = await packageManifest({ _: ['compare'], '--a': ma, '--b': ma });
    assert.equal(same.identical, true, 'a tree is identical to itself');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- win7 procprng: the module string rewrite for Chromium's checked ProcessPrng lookup ------------
import { retargetProcessPrng } from '../tools/win7/procprng.mjs';

/** Minimal PE32+ image with kernel32!LoadLibraryW / GetProcAddress in the IAT and lea/call code. */
function processPrngFixture({ sites = 3, includeV8String = true, extraPlainRef = false, firstCallSlot = 0x2400 } = {}) {
  const buf = Buffer.alloc(0x3000);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'latin1');
  const fh = 0x84;
  buf.writeUInt16LE(0x8664, fh);
  buf.writeUInt16LE(2, fh + 2);
  buf.writeUInt16LE(0xf0, fh + 16);
  const opt = fh + 20;
  buf.writeUInt16LE(0x20b, opt);
  buf.writeUInt32LE(0x2100, opt + 112 + 8);
  buf.writeUInt32LE(40, opt + 112 + 12);
  const st = opt + 0xf0;
  buf.write('.text', st, 'latin1');
  buf.writeUInt32LE(0x600, st + 8);
  buf.writeUInt32LE(0x1000, st + 12);
  buf.writeUInt32LE(0x600, st + 16);
  buf.writeUInt32LE(0x200, st + 20);
  buf.writeUInt32LE(0x60000020, st + 36);
  const s1 = st + 40;
  buf.write('.rdata', s1, 'latin1');
  buf.writeUInt32LE(0x2000, s1 + 8);
  buf.writeUInt32LE(0x2000, s1 + 12);
  buf.writeUInt32LE(0x2000, s1 + 16);
  buf.writeUInt32LE(0x800, s1 + 20);
  buf.writeUInt32LE(0x40000040, s1 + 36);

  const rva2off = (rva) => (rva < 0x2000 ? rva - 0x1000 + 0x200 : rva - 0x2000 + 0x800);
  const writeC = (rva, str, enc = 'latin1') => {
    const b = Buffer.from(`${str}\0`, enc);
    b.copy(buf, rva2off(rva));
  };
  writeC(0x2300, 'kernel32.dll');
  buf.writeUInt16LE(0, rva2off(0x2500));
  writeC(0x2502, 'LoadLibraryW');
  buf.writeUInt16LE(0, rva2off(0x2520));
  writeC(0x2522, 'GetProcAddress');
  for (const base of [0x2200, 0x2400]) {
    buf.writeBigUInt64LE(0x2500n, rva2off(base));
    buf.writeBigUInt64LE(0x2520n, rva2off(base) + 8);
  }
  const desc = rva2off(0x2100);
  buf.writeUInt32LE(0x2200, desc);
  buf.writeUInt32LE(0x2300, desc + 12);
  buf.writeUInt32LE(0x2400, desc + 16);

  const moduleStrRva = 0x2700;
  writeC(moduleStrRva, 'bcryptprimitives.dll', 'utf16le');
  const v8ModuleStrRva = 0x2780;
  writeC(v8ModuleStrRva, 'bcryptprimitives', 'utf16le');
  const prngRva = 0x2750;
  writeC(prngRva, 'ProcessPrng');

  function emitter(startRva) {
    let cur = startRva;
    return {
      get rva() { return cur; },
      raw: (...bs) => { const o = rva2off(cur); bs.forEach((b, i) => { buf[o + i] = b; }); cur += bs.length; },
      lea: (regOpcode, target) => { emitterApi.raw(0x48, 0x8d, regOpcode); const o = rva2off(cur); buf.writeInt32LE(target - (cur + 4), o); cur += 4; },
      callIat: (slotRva) => { const o = rva2off(cur); buf[o] = 0xff; buf[o + 1] = 0x15; buf.writeInt32LE(slotRva - (cur + 6), o + 2); cur += 6; },
    };
  }
  const emitterApi = emitter(0x1100);
  const siteRvas = [];
  for (let i = 0; i < sites; i += 1) {
    siteRvas.push(emitterApi.rva);
    emitterApi.lea(0x0d, moduleStrRva); // lea rcx, [module]
    emitterApi.callIat(firstCallSlot);
    emitterApi.raw(0x48, 0x89, 0xc1); // mov rcx, rax
    emitterApi.lea(0x15, prngRva); // lea rdx, [ProcessPrng]
    emitterApi.callIat(0x2408); // call [GetProcAddress]
    emitterApi.raw(0x48, 0x85, 0xc0); // test rax, rax
    emitterApi.raw(0x0f, 0x85, 0x03, 0x00, 0x00, 0x00); // jnz +3 (skip int3;ud2)
    emitterApi.raw(0xcc, 0x0f, 0x0b);
  }
  if (includeV8String) {
    emitterApi.lea(0x0d, v8ModuleStrRva); // V8's no-extension LoadLibraryW site
    emitterApi.callIat(0x2400);
    emitterApi.raw(0x48, 0x85, 0xc0); // test rax, rax
    emitterApi.raw(0x74, 0x10); // je abort (short jump)
    emitterApi.lea(0x15, prngRva);
    emitterApi.callIat(0x2408);
    emitterApi.raw(0x48, 0x85, 0xc0);
    emitterApi.raw(0x74, 0x05);
    emitterApi.raw(0x48, 0x83, 0xc4, 0x28, 0xc3);
    emitterApi.raw(0xcc); // int3 within 48 bytes of GetProcAddress call
    emitterApi.raw(0x90, 0x90);
  }
  if (extraPlainRef) {
    emitterApi.lea(0x15, moduleStrRva); // an unrelated reader of the same string
    emitterApi.raw(0xc3);
  }
  return { buf, moduleStrRva, moduleStrOff: rva2off(moduleStrRva), v8ModuleStrOff: rva2off(v8ModuleStrRva), textOff: 0x200, textSize: 0x600, siteRvas };
}

test('win7 procprng retargets only the checked ProcessPrng lookup string, and is idempotent', () => {
  const f = processPrngFixture();
  const before = Buffer.from(f.buf);
  const r1 = retargetProcessPrng(f.buf, { moduleName: 'win7fixups.dll' });
  assert.equal(r1.ok, true);
  assert.equal(r1.sites, 4);
  assert.equal(r1.changed, 2);
  // .text is untouched: only the string slot changed
  assert.deepEqual(f.buf.subarray(f.textOff, f.textOff + f.textSize), before.subarray(f.textOff, f.textOff + f.textSize));
  const slot = f.buf.subarray(f.moduleStrOff, f.moduleStrOff + 'bcryptprimitives.dll'.length * 2);
  assert.equal(slot.toString('utf16le').replace(/\0+$/, ''), 'win7fixups.dll');
  // ProcessPrng ASCII strings are still there for GetProcAddress
  assert.ok(f.buf.includes(Buffer.from('ProcessPrng\0')));

  // V8's no-extension slot also rewritten and padded to its own 16-char slot
  const v8slot = f.buf.subarray(f.v8ModuleStrOff, f.v8ModuleStrOff + 'bcryptprimitives'.length * 2);
  assert.equal(v8slot.toString('utf16le').replace(/\u0000+$/, ''), 'win7fixups.dll');
  // second pass: nothing to change, but all 4 sites are still recognised
  const r2 = retargetProcessPrng(f.buf, { moduleName: 'win7fixups.dll' });
  assert.equal(r2.ok, true);
  assert.equal(r2.sites, 4);
  assert.equal(r2.changed, 0);
});

test('win7 procprng refuses to touch a module string with a non-ProcessPrng xref, without writing', () => {
  const f = processPrngFixture({ extraPlainRef: true });
  const before = Buffer.from(f.buf);
  const r = retargetProcessPrng(f.buf, { moduleName: 'win7fixups.dll' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /refusing/);
  assert.deepEqual(f.buf, before, 'a refused run must not modify the image');
});

test('win7 procprng refuses when the first call is not LoadLibraryW or the name does not fit', () => {
  const wrongCall = processPrngFixture({ firstCallSlot: 0x2408 });
  const before = Buffer.from(wrongCall.buf);
  const r = retargetProcessPrng(wrongCall.buf, { moduleName: 'win7fixups.dll' });
  assert.equal(r.ok, false);
  assert.deepEqual(wrongCall.buf, before);

  const f = processPrngFixture();
  const longName = retargetProcessPrng(f.buf, { moduleName: 'a-module-name-that-is-way-too-long.dll' });
  assert.equal(longName.ok, false);
});


// --- delay-load descriptors: PeFile.delayImports() and shimImage delay re-attribution ----------------

/** Minimal PE32+ with a Delay Import directory (ImgDelayDescr, 32-byte entries). */
function delayFixture() {
  const buf = Buffer.alloc(0x4000);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'latin1');
  const fh = 0x84, opt = fh + 20;
  buf.writeUInt16LE(0x8664, fh);
  buf.writeUInt16LE(2, fh + 2);
  buf.writeUInt16LE(0xf0, fh + 16);
  buf.writeUInt16LE(0x20b, opt);
  buf.writeUInt32LE(0x5000, opt + 56); // sizeOfImage
  const dd = opt + 112;
  buf.writeUInt32LE(0x2100, dd + 13 * 8);
  buf.writeUInt32LE(5 * 32, dd + 13 * 8 + 4);
  const st = opt + 0xf0;
  const sec = (i, name, va, raw, vsize, rawSize, chars) => {
    const o = st + i * 40;
    buf.write(name, o, 'latin1');
    buf.writeUInt32LE(vsize, o + 8);
    buf.writeUInt32LE(va, o + 12);
    buf.writeUInt32LE(rawSize, o + 16);
    buf.writeUInt32LE(raw, o + 20);
    buf.writeUInt32LE(chars, o + 36);
  };
  sec(0, '.text', 0x1000, 0x200, 0x400, 0x800, 0x60000020);
  sec(1, '.rdata', 0x2000, 0x1000, 0x1000, 0x1000, 0x40000040);

  const r2o = (rva) => (rva < 0x2000 ? rva - 0x1000 + 0x200 : rva - 0x2000 + 0x1000);
  const putStr = (rva, text) => { Buffer.from(`${text}\0`, 'latin1').copy(buf, r2o(rva)); };

  function descriptor(i, dll, entries, grAttrs = 1) {
    const dOff = r2o(0x2100 + i * 32);
    const nameRva = 0x2200 + i * 0x40;
    const iatRva = 0x2400 + i * 0x40;
    const intRva = 0x2600 + i * 0x40;
    putStr(nameRva, dll);
    buf.writeUInt32LE(grAttrs, dOff);
    buf.writeUInt32LE(nameRva, dOff + 4);
    buf.writeUInt32LE(iatRva, dOff + 12);
    buf.writeUInt32LE(intRva, dOff + 16);
    entries.forEach((e, k) => {
      let val;
      if (typeof e === 'number') val = 0x8000000000000000n | BigInt(e);
      else { const nameBlobRva = 0x2800 + i * 0x100 + k * 0x40; buf.writeUInt16LE(0, r2o(nameBlobRva)); Buffer.from(`${e}\0`, 'latin1').copy(buf, r2o(nameBlobRva) + 2); val = BigInt(nameBlobRva); }
      buf.writeBigUInt64LE(val, r2o(intRva + k * 8));
      buf.writeBigUInt64LE(val, r2o(iatRva + k * 8));
    });
  }
  descriptor(0, 'user32.dll', ['GetPointerType', 'GetMessageW']);
  descriptor(1, 'advapi32.dll', ['RegCloseKey']);
  descriptor(2, 'd3d12.dll', [101]);
  descriptor(3, 'api-ms-win-core-winrt-l1-1-0.dll', ['UnmappedWinRtOnly']);
  return { buf, r2o };
}

test('PeFile.delayImports reads ImgDelayDescr pINT names and ordinals (not phmod)', () => {
  const { buf } = delayFixture();
  const pe = new PeFile(buf);
  const d = pe.delayImports();
  assert.equal(d.length, 4);
  assert.deepEqual(d.map((x) => x.dll), ['user32.dll', 'advapi32.dll', 'd3d12.dll', 'api-ms-win-core-winrt-l1-1-0.dll']);
  assert.deepEqual(d[0].functions.map((f) => f.name), ['GetPointerType', 'GetMessageW']);
  assert.equal(d[2].functions[0].ordinal, 101);
});

test('shimImage re-attributes only unresolvable delay descriptors and verifies slots', async () => {
  const { buf } = delayFixture();
  const tmp = path.join(tempDir('shimdelay-'), 't.exe');
  writeFileSync(tmp, buf);
  const win7 = new Map([
    ['user32.dll', new Set(['GetMessageW'])],
    ['advapi32.dll', new Set(['RegCloseKey'])],
  ]);
  const policyRows = [
    { name: 'GetPointerType', host: 'user32.dll', kit: 'win7fixups', strategy: 'fail-open' },
    { name: 'D3D12CreateDevice', host: 'd3d12.dll', kit: 'win7fixups', strategy: 'fail-open', delayOrdinal: 101 },
  ];
  const r = await shimImage(tmp, [], { win7, policyRows, shipped: new Set() });
  assert.deepEqual(r.problems, [], `verification problems: ${(r.problems || []).join('; ')}`);
  const after = new PeFile(readFileSync(tmp)).delayImports();
  assert.equal(after[0].dll, 'win7fixups.dll');
  assert.deepEqual(after[0].functions.map((f) => f.name), ['GetPointerType', 'GetMessageW']);
  assert.equal(after[1].dll, 'advapi32.dll', 'a delay descriptor Win7 already satisfies stays untouched');
  assert.equal(after[2].dll, 'win7fixups.dll');
  assert.equal(after[2].functions[0].ordinal, 101, 'ordinal thunk position/value preserved');
  assert.equal(after[3].dll, 'api-ms-win-core-winrt-l1-1-0.dll', 'unhandled delay symbol is never silently forwarded');
  assert.ok(r.forwards.some((f) => f.name === 'GetMessageW' && f.host === 'user32'));
  assert.ok(r.ordinals.some((o) => o.name === 'D3D12CreateDevice' && o.ordinal === 101));
});


// --- win7 lookup: dynamic GetProcAddress lookup routing, and the first-chunk bootstrap ---------
import { lookupImage } from '../tools/win7/lookup.mjs';
import { bootstrapSource, readEdition, editionDefines } from '../overlay/companion/build/index.mjs';
import { detectHost, applyCommandLine } from '../overlay/companion/win7/index.ts';
import { edition, feature, identity, autoUpdateEnabled } from '../overlay/companion/edition/index.ts';

function lookupFixture() {
  const buf = Buffer.alloc(0x2800);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'latin1');
  const fh = 0x84;
  buf.writeUInt16LE(0x8664, fh);
  buf.writeUInt16LE(2, fh + 2);
  buf.writeUInt16LE(0xf0, fh + 16);
  const opt = fh + 20;
  buf.writeUInt16LE(0x20b, opt);
  buf.writeUInt32LE(0x4000, opt + 56); // SizeOfImage
  buf.writeUInt32LE(0x2100, opt + 112 + 8);
  buf.writeUInt32LE(40, opt + 112 + 12);
  const st = opt + 0xf0;
  buf.write('.text', st, 'latin1');
  buf.writeUInt32LE(0x600, st + 8);
  buf.writeUInt32LE(0x1000, st + 12);
  buf.writeUInt32LE(0x600, st + 16);
  buf.writeUInt32LE(0x200, st + 20);
  buf.writeUInt32LE(0x60000020, st + 36);
  const s1 = st + 40;
  buf.write('.rdata', s1, 'latin1');
  // VirtualSize (0x1000) intentionally smaller than rawSize (0x2000): tail past 0x3000 is claimable.
  buf.writeUInt32LE(0x1000, s1 + 8);
  buf.writeUInt32LE(0x2000, s1 + 12);
  buf.writeUInt32LE(0x2000, s1 + 16);
  buf.writeUInt32LE(0x800, s1 + 20);
  buf.writeUInt32LE(0x40000040, s1 + 36);

  const rva2off = (rva) => (rva < 0x2000 ? rva - 0x1000 + 0x200 : rva - 0x2000 + 0x800);
  const writeC = (rva, str, enc = 'latin1') => {
    const b = Buffer.from(`${str}\0`, enc);
    b.copy(buf, rva2off(rva));
  };
  writeC(0x2300, 'kernel32.dll');
  writeC(0x2502, 'GetModuleHandleW');
  writeC(0x2522, 'GetProcAddress');
  writeC(0x2542, 'LoadLibraryW');
  for (const base of [0x2200, 0x2400]) {
    buf.writeBigUInt64LE(0x2500n, rva2off(base));
    buf.writeBigUInt64LE(0x2520n, rva2off(base) + 8);
    buf.writeBigUInt64LE(0x2540n, rva2off(base) + 16);
    buf.writeBigUInt64LE(0n, rva2off(base) + 24);
  }
  const desc = rva2off(0x2100);
  buf.writeUInt32LE(0x2200, desc);
  buf.writeUInt32LE(0x2300, desc + 12);
  buf.writeUInt32LE(0x2400, desc + 16);

  const moduleRva = 0x2700;
  writeC(moduleRva, 'ws2_32.dll', 'utf16le');
  const hostNameRva = 0x2740;
  writeC(hostNameRva, 'GetHostNameW');
  const otherProcRva = 0x2760;
  writeC(otherProcRva, 'GetAddrInfoW');

  function makeEmitter(startRva) {
    let cur = startRva;
    return {
      get rva() { return cur; },
      raw: (...bs) => { const o = rva2off(cur); bs.forEach((b, i) => { buf[o + i] = b; }); cur += bs.length; },
      lea: (modrmReg, target) => { const o = rva2off(cur); buf[o] = 0x48; buf[o + 1] = 0x8d; buf[o + 2] = modrmReg; buf.writeInt32LE(target - (cur + 7), o + 3); cur += 7; },
      callIat: (slotRva) => { const o = rva2off(cur); buf[o] = 0xff; buf[o + 1] = 0x15; buf.writeInt32LE(slotRva - (cur + 6), o + 2); cur += 6; },
    };
  }
  const e = makeEmitter(0x1100);
  const siteALeaRva = e.rva;
  e.lea(0x0d, moduleRva);
  e.callIat(0x2400); // GetModuleHandleW
  e.raw(0x48, 0x89, 0xc1);
  e.lea(0x15, hostNameRva);
  e.callIat(0x2408); // GetProcAddress

  const siteBLeaRva = e.rva;
  e.lea(0x0d, moduleRva); // another lookup from ws2_32 for a DIFFERENT function — must stay untouched
  e.callIat(0x2400);
  e.raw(0x48, 0x89, 0xc1);
  e.lea(0x15, otherProcRva);
  e.callIat(0x2408);

  // Unrelated reader of the GetHostNameW string, far away from any module-handle call
  const d = makeEmitter(0x1500);
  d.lea(0x05, hostNameRva);
  d.raw(0xc3);

  return { buf, rva2off, moduleRva, siteALeaRva, siteBLeaRva, siteBLeaOff: rva2off(siteBLeaRva) };
}

test('win7 lookup routes only the matching GetHostNameW lookup lea and is byte-idempotent', () => {
  const f = lookupFixture();
  const before = Buffer.from(f.buf);
  const pre = lookupImage(Buffer.from(before), { verify: true });
  assert.equal(pre.ok, false);

  const r1 = lookupImage(f.buf);
  assert.equal(r1.ok, true);
  assert.equal(r1.sites, 1);
  assert.equal(r1.changed, 1);
  assert.ok(r1.targetStrRva >= 0x3000, 'replacement string must live past original VirtualSize');

  // L"ws2_32.dll" bytes are untouched, and the GetAddrInfoW lookup still points at them.
  assert.ok(f.buf.subarray(f.rva2off(0x2700), f.rva2off(0x2700) + 22).equals(before.subarray(f.rva2off(0x2700), f.rva2off(0x2700) + 22)));
  assert.ok(f.buf.subarray(f.siteBLeaOff, f.siteBLeaOff + 7).equals(before.subarray(f.siteBLeaOff, f.siteBLeaOff + 7)));

  const v = lookupImage(Buffer.from(f.buf), { verify: true });
  assert.equal(v.ok, true);
  assert.equal(v.sites, 1);

  const afterR1 = Buffer.from(f.buf);
  const r2 = lookupImage(f.buf);
  assert.equal(r2.ok, true);
  assert.equal(r2.sites, 1);
  assert.equal(r2.changed, 0);
  assert.ok(f.buf.equals(afterR1), 'second run must not move strings or displace bytes');
});

test('win7 lookup finds no target when module string or proc name does not match', () => {
  const f = lookupFixture();
  const r = lookupImage(f.buf, { sourceModule: 'wsock32.dll' });
  assert.equal(r.sites, 0);
  assert.equal(r.changed, 0);
});

function mockBootstrapRun({ release, platform = 'win32', plan, initialEnv = {} }) {
  const ed = readEdition();
  const win7Plan = plan ?? JSON.parse(JSON.stringify(requirePlanJson()));
  const calls = { setName: [], setPath: [], setAppUserModelId: [], switches: [] };
  const mockApp = {
    setName: (v) => calls.setName.push(v),
    setPath: (k, v) => calls.setPath.push([k, v]),
    setAppUserModelId: (v) => calls.setAppUserModelId.push(v),
    getPath: (k) => (k === 'appData' ? 'C:\\AppData' : `C:\\${k}`),
    commandLine: { appendSwitch: (n, v) => calls.switches.push(v === undefined ? n : `${n}=${v}`) },
  };
  const mockProcess = { platform, env: { ...initialEnv } };
  const req = (id) => {
    if (id === 'electron') return { app: mockApp };
    if (id === 'node:os') return { homedir: () => 'C:\\Users\\u', release: () => release };
    if (id === 'node:path') return { join: (...parts) => parts.join('\\') };
    throw new Error(`unexpected require ${id}`);
  };
  new Function('require', 'process', bootstrapSource(ed, win7Plan))(req, mockProcess);

  // Expected switches from detectHost + applyCommandLine on the same host/release/plan.
  const expectedSwitches = [];
  applyCommandLine(detectHost({ platform, release, plan: win7Plan }), { appendSwitch: (n, v) => expectedSwitches.push(v === undefined ? n : `${n}=${v}`) });
  return { calls, expectedSwitches, env: mockProcess.env };
}

import { readFileSync as __readFileSync } from 'node:fs';
function requirePlanJson() {
  return JSON.parse(__readFileSync(new URL('../overlay/companion/win7/plan.json', import.meta.url), 'utf8'));
}

test('win7 bootstrap applies community identity and the same switches as detectHost across OS versions', () => {
  const cases = [
    { release: '6.1.7601', platform: 'win32', expectedCount: 2 },
    { release: '6.1.7600', platform: 'win32', expectedCount: 2 },
    { release: '6.2.9200', platform: 'win32', expectedCount: 0 },
    { release: '10.0.22631', platform: 'win32', expectedCount: 0 },
    { release: '6.1.7601', platform: 'linux', expectedCount: 0 },
  ];
  for (const c of cases) {
    const r = mockBootstrapRun(c);
    assert.deepEqual(r.calls.switches, r.expectedSwitches, `switch mismatch for ${c.platform} ${c.release}`);
    assert.equal(r.calls.switches.length, c.expectedCount, `switch count for ${c.platform} ${c.release}`);
    assert.equal(r.env.KIMI_CODE_HOME, 'C:\\Users\\u\\.kimi-code-community');
    assert.deepEqual(r.calls.setName, ['KimiCodeCommunity']);
    assert.deepEqual(r.calls.setPath, [['userData', 'C:\\AppData\\KimiCodeCommunity']]);
    assert.deepEqual(r.calls.setAppUserModelId, ['dev.kimi-code-win7.community']);
  }
  const keep = mockBootstrapRun({ release: '6.1.7601', initialEnv: { KIMI_CODE_HOME: 'D:\\custom-home' } });
  assert.equal(keep.env.KIMI_CODE_HOME, 'D:\\custom-home', 'an explicit user KIMI_CODE_HOME is never overwritten');
});

test('edition() and injectedPlan() read bare globals when set and fall back safely when undefined', async () => {
  assert.equal(identity().homeDirName, '.kimi-code');
  assert.equal(feature('account.oauth'), false);
  assert.equal(autoUpdateEnabled(), true);

  globalThis.__KIMI_EDITION__ = readEdition();
  globalThis.__KIMI_WIN7__ = JSON.parse(__readFileSync(new URL('../overlay/companion/win7/plan.json', import.meta.url), 'utf8'));
  try {
    assert.equal(identity().homeDirName, '.kimi-code-community');
    assert.equal(identity().userDataDirName, 'KimiCodeCommunity');
    assert.equal(feature('account.oauth'), true, 'account OAuth login is intentionally preserved in the community edition');
    assert.equal(autoUpdateEnabled(), false);
    const { injectedPlan } = await import('../overlay/companion/win7/index.ts');
    assert.equal(injectedPlan()?.applyWhen?.maxWindowsVersion, '6.1.7601');
  } finally {
    delete globalThis.__KIMI_EDITION__;
    delete globalThis.__KIMI_WIN7__;
  }
  assert.equal(identity().homeDirName, '.kimi-code');
  // editionDefines() shape matches what tsdown/vite pass to `define` (JSON-stringified values for bare identifiers).
  const defs = editionDefines();
  assert.equal(JSON.parse(defs.__KIMI_EDITION__).id, 'kimi-code-community-win7');
  assert.equal(typeof defs.__KIMI_WIN7__, 'string');
  assert.equal(typeof edition, 'function');
});


// --- win7 useragent: pre-WIN10 UniversalApiContract hint NOTREACHED fix -------------------------
import { patchUserAgentPlatformHint, buildReplacement } from '../tools/win7/useragent.mjs';

test('win7 useragent patches only executable-section branch, preserves call/jmp targets, idempotent', () => {
  const buf = Buffer.alloc(0x1000);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'latin1');
  const fh = 0x84, opt = fh + 20, st = opt + 0xf0;
  buf.writeUInt16LE(0x8664, fh);
  buf.writeUInt16LE(2, fh + 2);
  buf.writeUInt16LE(0xf0, fh + 16);
  buf.writeUInt16LE(0x20b, opt);
  buf.write('.text', st, 'latin1');
  buf.writeUInt32LE(0x400, st + 8);
  buf.writeUInt32LE(0x1000, st + 12);
  buf.writeUInt32LE(0x400, st + 16);
  buf.writeUInt32LE(0x200, st + 20);
  buf.writeUInt32LE(0x60000020, st + 36);
  const s1 = st + 40;
  buf.write('.rdata', s1, 'latin1');
  buf.writeUInt32LE(0x200, s1 + 8);
  buf.writeUInt32LE(0x2000, s1 + 12);
  buf.writeUInt32LE(0x200, s1 + 16);
  buf.writeUInt32LE(0x600, s1 + 20);
  buf.writeUInt32LE(0x40000040, s1 + 36);

  // Original 25-byte block placed at RVA 0x1100 (file off 0x300): call -> 0x1200, jmp -> 0x1050.
  const codeRva = 0x1100;
  const off = 0x200 + (codeRva - 0x1000);
  buf.write('e84f00000089c38d43f983f806733783c3fa31ffe9f0feffff', off, 'hex');
  const fakeCallRva = 0x1200, fakeJmpRva = 0x1050;
  buf.writeInt32LE(fakeCallRva - (codeRva + 5), off + 1);
  buf.writeInt32LE(fakeJmpRva - (codeRva + 25), off + 21);
  // Decoy identical byte pattern in .rdata (not executable) must NOT be touched and NOT counted.
  const decoyOff = 0x600 + 0x40;
  buf.copy(buf, decoyOff, off, off + 25);
  const decoyBefore = Buffer.from(buf.subarray(decoyOff, decoyOff + 25));

  const r1 = patchUserAgentPlatformHint(buf);
  assert.equal(r1.ok, true);
  assert.equal(r1.sites, 1);
  assert.equal(r1.changed, 1);
  // Original call target and jmp target preserved exactly.
  assert.equal(buf.readInt32LE(off + 1), fakeCallRva - (codeRva + 5), 'call rel32 unchanged');
  assert.equal(codeRva + 24 + buf.readInt32LE(off + 20), fakeJmpRva, 'jmp still targets original destination');
  // Decoy in non-executable .rdata untouched.
  assert.ok(buf.subarray(decoyOff, decoyOff + 25).equals(decoyBefore));

  const v = patchUserAgentPlatformHint(Buffer.from(buf), { verify: true });
  assert.equal(v.ok, true);
  assert.equal(v.sites, 1);

  const after1 = Buffer.from(buf);
  const r2 = patchUserAgentPlatformHint(buf);
  assert.equal(r2.ok, true);
  assert.equal(r2.changed, 0);
  assert.equal(r2.sites, 1);
  assert.ok(buf.equals(after1));

  // buildReplacement is a pure helper with explicit bounds checks.
  assert.equal(buildReplacement(Buffer.from("e84f00000089c38d43f983f806733783c3fa31ffe9f0feffff", "hex")).length, 25);
  assert.throws(() => buildReplacement(Buffer.alloc(25)), /does not match/);
});


// --- semanticRedirects in shimPlan: whole-descriptor move for kit semantic override ---------------
import { shimPlan } from '../tools/win7/shimimports.mjs';

test('shimPlan includes semanticRedirects (NtQueryInformationProcess from ntdll.dll onto win7fixups)', async () => {
  const plan = await shimPlan();
  const ntdll = plan.find((p) => p.dll === 'ntdll.dll');
  assert.ok(ntdll, 'shimPlan must contain an ntdll.dll entry');
  assert.ok(ntdll.names.includes('NtQueryInformationProcess'), 'ntdll.dll plan must include NtQueryInformationProcess');
  assert.equal(ntdll.target, 'win7fixups');
});

// --- release notes embed only the verified current conclusion, never superseded history ------------
import { currentVerdictSection, render } from '../tools/release/prepare.mjs';

test('release notes embed only the current Win7 conclusion and drop superseded history', () => {
  const md = ['# Windows 7 结论', '', '## 当前结论（test）', '', 'clean install reached ui-ready.', '', '## 历史记录（旧）', '', 'Electron 45 cannot run.'].join('\n');
  const cur = currentVerdictSection(md);
  assert.equal(cur, 'clean install reached ui-ready.');
  assert.throws(() => currentVerdictSection('# title\n\nno current heading'), /当前结论/);
  const notes = render({
    version: '0.1.0', upstream: { version: 'x', tag: 't', commit: 'c', repository: 'https://example.invalid/r' },
    patches: [{ rel: '00-edition/0001-x.patch', subject: 's', upstream: 'not-required' }], byTopic: {},
    surfaces: [], statusFindings: [], kit: null, artifacts: [], gates: {}, verdict: md, generatedAt: 'now',
  });
  assert.ok(notes.includes('clean install reached ui-ready.'));
  assert.ok(!notes.includes('Electron 45 cannot run.'));
});

// --- installer & bundled PowerShell/Git contracts (prevent silent regressions) -----------------

test('NSIS bundled options contract: default checked, version-upgrade logic, offline UCRT, uninstall leaves them alone', () => {
  const raw = readFileSync('overlay/companion/nsis/powershell72.nsh', 'utf8');
  assert.equal(raw.charCodeAt(0), 0xfeff, 'nsh file must keep UTF-8 BOM so NSIS parses labels correctly');
  assert.ok(raw.includes('StrCpy $KimiPs72Selected "1"') && raw.includes('StrCpy $KimiGitSelected "1"'), 'both bundled options default to selected');
  assert.ok(raw.includes('/KIMI_NO_PS72') && raw.includes('/KIMI_NO_GIT'), 'independent skip switches supported');
  assert.ok(raw.includes('Call KimiCompareVersions'), 'both components must compare installed vs embedded version');
  assert.ok(raw.includes('"-1"'), 'lower installed version triggers upgrade path');
  assert.ok(raw.includes('keeping existing'), 'equal or newer versions are kept without downgrade');
  assert.ok(raw.includes('File "$%KIMI_GIT_WIN7_INSTALLER%"'), 'bundled Git installer is embedded into the Kimi installer');
  assert.ok(raw.includes('PWRSHPLUGIN_VERSION=4.0.0.0') && !raw.includes('ENABLE_PSREMOTING=1'), 'WinRM remoting stays off');
  assert.ok(raw.includes('UNIVERSAL_C_RUNTIME_INSTALLED=1'), 'MSI UCRT launch-condition override used only when UCRT missing');
  assert.ok(raw.includes('System UCRT present: local UCRT deployment not needed'), 'local UCRT mechanism skipped when system UCRT exists');
  assert.ok(!raw.includes('CopyFiles') || !/CopyFiles[^\r\n]*\$WINDIR/i.test(raw), 'UCRT must never be copied into system directories');
  assert.ok(!/msiexec[^\r\n]*\/x\s/i.test(raw) && !/msiexec[^\r\n]*\/uninstall/i.test(raw), 'never uninstall PowerShell via msiexec');
});

test('Git Win7 adaptation module pins and kit-extra cover expected symbols', () => {
  const cfg = JSON.parse(readFileSync('modules/git-for-windows-win7/config.json', 'utf8'));
  assert.match(cfg.upstream.tag, /^v\d+\.\d+\.\d+\.windows\.\d+$/, 'Git pin tag is a git-for-windows release tag');
  const expectedVersion = cfg.upstream.tag.slice(1).replace('.windows.', '.');
  assert.equal(cfg.upstream.version, expectedVersion, 'version field derives from tag');
  assert.equal(cfg.upstream.assetName, `PortableGit-${cfg.upstream.version}-64-bit.7z.exe`);
  assert.match(cfg.upstream.sha256, /^[0-9a-f]{64}$/);
  assert.ok(cfg.target.entryImages.includes('cmd/git.exe') && cfg.target.entryImages.includes('bin/bash.exe'));
  const extraC = readFileSync('modules/git-for-windows-win7/kit-extra.c', 'utf8');
  for (const sym of ['GetEnabledXStateFeatures', 'InitializeContext', 'LocateXStateFeature', 'SetXStateFeaturesMask', 'D3DCompile', 'D3D12SerializeRootSignature']) {
    assert.ok(extraC.includes(sym), `kit-extra.c implements ${sym}`);
  }
  const gitNsi = readFileSync('modules/git-for-windows-win7/nsis/installer.nsi', 'utf8');
  assert.ok(gitNsi.includes('DisplayVersion') && gitNsi.includes('WriteUninstaller'), 'Git Win7 installer registers version and uninstaller');
  assert.ok(gitNsi.includes('/KIMI_NO_PATH'), 'Git installer supports /KIMI_NO_PATH for non-polluting tests');
});

test('patch series includes 20-build/0010 and PS 2.0 mutex lock patch, vendor pins UCRT sha256', () => {
  const series = readFileSync('patches/series', 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  for (const rel of ['20-build/0009-per-machine-and-powershell-72.patch', '10-win7/0002-powershell-2-process-fallback.patch', '10-win7/0003-power-settings-lock-powershell-2.patch']) {
    assert.ok(series.includes(rel), `series contains ${rel}`);
  }
  assert.ok(series.some((l) => l.startsWith('20-build/0010-')), 'series contains the Git bundle patch');
  const p10 = readFileSync('patches/10-win7/0003-power-settings-lock-powershell-2.patch', 'utf8');
  const added = p10.split(/\r?\n/).filter((l) => l.startsWith('+') && !l.startsWith('+++')).join('\n');
  assert.ok(added.includes('New-Object System.Threading.Mutex') && added.includes('$m.Close()'));
  assert.ok(!added.includes('::new(') && !added.includes('.Dispose()'));
  const vendor = JSON.parse(readFileSync('vendor/manifest.json', 'utf8'));
  assert.equal(vendor.artifacts.find((a) => a.name === 'powershell-7.2.24-x64-msi')?.sha256, '9433f116d15d366d5900db68d76410683a3fce1492aeeb003f2ab9e6af89a7f9');
  assert.equal(vendor.artifacts.find((a) => a.name === 'kb2999226-ucrt-msu')?.sha256, '43234d2986ca9b0de75d5183977964d161a8395c3396279ddfc9b20698e5bc34');
});

test('install-check keeps /D= last and isolates both bundled components by default', () => {
  const src = readFileSync('tools/package/installcheck.mjs', 'utf8');
  assert.ok(src.includes("installArgs.push('/KIMI_NO_PS72')") && src.includes("installArgs.push('/KIMI_NO_GIT')"));
  assert.ok(src.includes('installArgs.push(`/D=${target}`)'));
});

test('git-upstream gate: tag parsing, 4-tuple ordering, and the two CI run rules', async () => {
  const { parseGitTag, compareGitTags, decideGit } = await import('../tools/ci/git-tag.mjs');
  assert.deepEqual(parseGitTag('v2.56.1.windows.2'), [2, 56, 1, 2]);
  assert.equal(parseGitTag('v2.56.1'), null);
  assert.ok(compareGitTags('v2.56.1.windows.2', 'v2.56.1.windows.1') > 0);
  assert.ok(compareGitTags('v2.57.0.windows.1', 'v2.56.10.windows.9') > 0, 'numeric compare, not lexicographic');
  assert.ok(compareGitTags('v2.56.1.windows.2', 'v2.56.1.windows.2') === 0);

  const pin = 'v2.56.1.windows.2';
  const newer = 'v2.56.2.windows.1';
  assert.equal(decideGit({ newest: pin, pin, headSha: 'a', previous: null }).run, false, 'no newer Git release -> skip');
  assert.equal(decideGit({ newest: 'v2.56.0.windows.9', pin, headSha: 'a', previous: null }).run, false, 'older tag -> skip');
  assert.equal(decideGit({ newest: newer, pin, headSha: 'a', previous: { conclusion: 'failure', headSha: 'a' } }).run, false, 'failed last run on unchanged HEAD -> skip');
  assert.equal(decideGit({ newest: newer, pin, headSha: 'b', previous: { conclusion: 'failure', headSha: 'a' } }).run, true, 'new commit to this repo re-arms the workflow');
  assert.equal(decideGit({ newest: newer, pin, headSha: 'a', previous: { conclusion: 'success', headSha: 'x' } }).run, true, 'previous success does not block a new Git release');
});

test('git bump-pin pure helpers: version, PortableGit asset selection, digest extraction', async () => {
  const { parseGitVersion, pickPortableGitAsset, sha256FromDigest } = await import('../tools/git/bump-pin.mjs');
  assert.equal(parseGitVersion('v2.56.1.windows.2'), '2.56.1.2');
  assert.throws(() => parseGitVersion('1.2.3'));
  const assets = [
    { name: 'Git-2.57.0-64-bit.exe', size: 100, browser_download_url: 'https://example/installer.exe' },
    { name: 'PortableGit-2.57.0-64-bit.7z.exe', size: 69576064, browser_download_url: 'https://example/portable.7z.exe', digest: 'sha256:' + 'a'.repeat(64) },
    { name: 'PortableGit-2.57.0-arm64.7z.exe', size: 1, browser_download_url: 'https://example/arm64.7z.exe' },
  ];
  const picked = pickPortableGitAsset(assets, '2.57.0.1');
  assert.equal(picked.assetName, 'PortableGit-2.57.0-64-bit.7z.exe');
  assert.equal(picked.size, 69576064);
  assert.equal(sha256FromDigest(picked.asset.digest), 'a'.repeat(64));
  assert.equal(sha256FromDigest('md5:abc'), null);
  assert.throws(() => pickPortableGitAsset([], '2.57.0.1'));
});

test('Git standalone NSIS script: safe PATH registry key, Function layout order, Inno pre-uninstall', () => {
  const nsi = readFileSync('modules/git-for-windows-win7/nsis/installer.nsi', 'utf8');
  assert.ok(nsi.includes('"SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"'), 'Environment registry path has all backslashes');
  assert.ok(!nsi.includes('SYSTEMCurrentControlSet'), 'no missing-backslash registry path');
  assert.ok(nsi.includes('"$INSTDIR\\cmd"') && !nsi.includes('$INSTDIRcmd'), 'target PATH entry is $INSTDIR\\cmd');
  assert.ok(!nsi.includes('WordFind'), 'PATH logic uses pure StrCpy scanning without WordFind register clobbering');
  assert.ok(!nsi.includes('${__LINE__}'), 'no ${__LINE__} labels in installer.nsi');
  const unSec = nsi.indexOf('Section "Uninstall"');
  const unFn = nsi.indexOf('Function un.KimiGitRemoveFromPath');
  assert.ok(unSec > 0 && unFn > unSec, 'un. Function is defined after the uninstall Section');
  assert.ok(nsi.includes('Git_is1') && nsi.includes('/VERYSILENT'), 'pre-existing Inno Git uninstalled cleanly first');
  assert.ok(nsi.includes('SetRegView 64'), 'uses 64-bit registry view');
});

test('PowerShell72 NSIS include: $$ escaping, Function+Call, no ${__LINE__} labels', () => {
  const raw = readFileSync('overlay/companion/nsis/powershell72.nsh', 'utf8');
  assert.ok(raw.includes('$$PSVersionTable.PSVersion.ToString()'), 'PowerShell $ escaped for NSIS');
  assert.ok(!raw.includes('${__LINE__}'), 'no ${__LINE__} anywhere in nsh');
  assert.ok(raw.includes('Call KimiInstallPs72') && raw.includes('Call KimiInstallGit') && raw.includes('Call KimiDeployUcrtLocal'));
  assert.ok(raw.includes('Function KimiCompareVersions') && raw.includes('Function KimiCleanVersionStr'));
});

test('NSIS upgrade running-process hook: native tools only, shared by installer and uninstaller, never fake exit 0', () => {
  const raw = readFileSync('overlay/companion/nsis/powershell72.nsh', 'utf8');
  const macroStart = raw.indexOf('!macro customCheckAppRunning');
  assert.ok(macroStart > 0, 'customCheckAppRunning hook is defined');
  assert.ok(macroStart < raw.indexOf('!ifndef BUILD_UNINSTALLER'), 'hook defined outside BUILD_UNINSTALLER so uninstaller uses it too');
  const macroEnd = raw.indexOf('!macroend', macroStart) + '!macroend'.length;
  const body = raw.slice(macroStart, macroEnd);
  assert.ok(!body.includes('powershell.exe'), 'never call powershell.exe via nsExec (Win7 PS 2.0 fails to start in nsExec pipe handles)');
  assert.ok(body.includes('tasklist') && body.includes('findstr') && body.includes('taskkill.exe') && body.includes('/F /IM "${APP_EXECUTABLE_FILENAME}"'), 'uses native tasklist/findstr and force taskkill scoped to exact image name');
  const quitIdx = [];
  for (let at = body.indexOf('Quit'); at !== -1; at = body.indexOf('Quit', at + 4)) quitIdx.push(at);
  assert.ok(quitIdx.length >= 2, 'explicit quit paths exist');
  for (const q of quitIdx) assert.ok(body.slice(Math.max(0, q - 40), q).includes('SetErrorLevel 2'), 'every Quit in running-check is preceded by SetErrorLevel 2 (no false exit 0)');
});

test('NSIS bundle persistence, exact DisplayVersion, Git delegated to own installer, PS equal-skip default', () => {
  const raw = readFileSync('overlay/companion/nsis/powershell72.nsh', 'utf8');
  assert.ok(raw.includes('ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" "KimiPs72Selected"') && raw.includes('ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" "KimiGitSelected"'), 'customInit reads last bundle choices');
  assert.ok(raw.includes('WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "KimiPs72Selected"') && raw.includes('WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "KimiGitSelected"'), 'customInstall persists bundle choices');
  assert.ok(raw.includes('/KIMI_WITH_PS72') && raw.includes('/KIMI_WITH_GIT') && raw.includes('/KIMI_NO_PS72') && raw.includes('/KIMI_NO_GIT'), 'positive and negative silent switches supported');
  assert.ok(raw.includes('WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "$%KIMI_UPSTREAM_DISPLAY_VERSION%"'), 'DisplayVersion gets exact upstream tag version');

  const gitFnStart = raw.indexOf('Function KimiInstallGit');
  const gitFnBody = raw.slice(gitFnStart, raw.indexOf('FunctionEnd', gitFnStart));
  assert.ok(gitFnBody.includes('File "$%KIMI_GIT_WIN7_INSTALLER%"') && gitFnBody.includes('ExecWait'), 'main installer runs embedded Git installer when selected');
  assert.ok(!gitFnBody.includes('--version') && !gitFnBody.includes('KimiCompareVersions'), 'Git version comparison lives inside Git installer, not duplicated in main wrapper');
  assert.ok(gitFnBody.includes('/KIMI_REINSTALL') && raw.includes('/KIMI_REINSTALL_GIT'), 'main installer forwards optional force-reinstall to Git installer');

  const psFnStart = raw.indexOf('Function KimiInstallPs72');
  const psFnBody = raw.slice(psFnStart, raw.indexOf('FunctionEnd', psFnStart));
  assert.ok(psFnBody.includes('"skipped-same"') && psFnBody.includes('"kept-newer"') && psFnBody.includes('"upgraded"'), 'PowerShell distinguishes equal-skip, keep-newer and upgrade');
  assert.ok(psFnBody.includes('KimiLastPs72Action') && psFnBody.includes('REINSTALL=ALL REINSTALLMODE=vamus') && raw.includes('/KIMI_REINSTALL_PS72'), 'PowerShell equal default skips but supports MSI repair/reinstall option');
});

test('plain NSIS Function bodies in powershell72.nsh never use late-included registry key defines at parse time', () => {
  const raw = readFileSync('overlay/companion/nsis/powershell72.nsh', 'utf8');
  assert.ok(raw.includes('!define KIMI_APP_REG_KEY') && raw.includes('!define KIMI_UNINSTALL_REG_KEY'), 'parse-safe registry key constants derived from -DAPP_GUID / -DUNINSTALL_APP_KEY are defined');
  const fnRe = /^Function\s+[^\n]+\r?\n[\s\S]*?^FunctionEnd/gm;
  const blocks = raw.match(fnRe) ?? [];
  assert.ok(blocks.length >= 5, 'Function bodies found for scan');
  for (const b of blocks) {
    assert.ok(!b.includes('${INSTALL_REGISTRY_KEY}') && !b.includes('${UNINSTALL_REGISTRY_KEY}'), 'multiUser.nsh defines expand too late inside plain Function bodies; use KIMI_APP_REG_KEY / KIMI_UNINSTALL_REG_KEY');
  }
});

test('Git standalone NSIS clean upgrade: mirrored registry views, ExecWait PS2 path-scoped stop, stale cleanup guards', () => {
  const nsi = readFileSync('modules/git-for-windows-win7/nsis/installer.nsi', 'utf8').replace(/\r\n/g, '\n');
  assert.ok(nsi.includes('InstallDirRegKey HKLM "${REG_APP}" "InstallLocation"'), 'native InstallDirRegKey enabled (mirrored views make it work before .onInit)');
  assert.ok(nsi.includes('SetRegView 32\n  WriteRegStr HKLM "${REG_APP}" "InstallLocation"'), 'InstallLocation also written in 32-bit view for pre-onInit InstallDirRegKey lookup');
  assert.ok(nsi.includes('SetRegView 32\n  DeleteRegKey HKLM "${REG_APP}"'), '32-bit mirrored REG_APP key removed on uninstall');
  assert.ok(!nsi.includes('nsExec::Exec `"$SYSDIR\\WindowsPowerShell'), 'never run Windows PowerShell via nsExec in Git installer either');
  assert.ok(nsi.includes('ExecWait `"$SYSDIR\\WindowsPowerShell\\v1.0\\powershell.exe"') && nsi.includes('Get-WmiObject Win32_Process') && nsi.includes('ExecutablePath.ToLower().StartsWith'), 'ExecWait PS2 stops only processes inside target Git directory');
  assert.ok(nsi.includes('KimiCleanGitDir') && nsi.includes('RMDir /r "$INSTDIR"') && nsi.includes('StrLen $R6 $INSTDIR'), 'clean wipe of prior Git dir with root/system directory guards');
  assert.ok(nsi.includes('Function KimiCleanVersionStr') && nsi.includes('Function KimiCompareVersions') && nsi.includes('"$INSTDIR\\cmd\\git.exe" --version'), 'Git installer itself probes and compares installed git version');
  assert.ok(nsi.includes('"skipped-same"') && nsi.includes('"kept-newer"') && nsi.includes('"upgraded"') && nsi.includes('"reinstalled"'), 'Git installer implements upgrade, equal-skip, keep-newer and reinstall branches');
  assert.ok(nsi.includes('LastInstallAction') && nsi.includes('"/KIMI_REINSTALL"') && nsi.includes('KimiSkipGitInstall'), 'Git installer records LastInstallAction and supports /KIMI_REINSTALL');
});

test('release version patch and release notes upgrading section are wired', () => {
  const series = readFileSync('patches/series', 'utf8').split(/\r?\n/);
  const entry = series.find((l) => l.startsWith('20-build/0011-'));
  assert.ok(entry, 'series includes 20-build/0011 version reporting patch');
  const p = readFileSync(`patches/${entry}`, 'utf8');
  const added = p.split(/\r?\n/).filter((l) => l.startsWith('+') && !l.startsWith('+++')).join('\n');
  assert.ok(added.includes('version: appBaseVersion') && added.includes('KIMI_UPSTREAM_DISPLAY_VERSION'), 'patch sets extraMetadata version to base semver and DisplayVersion env to exact tag');
  const prepare = readFileSync('tools/release/prepare.mjs', 'utf8');
  assert.ok(prepare.includes('## 升级 / Upgrading'), 'release notes include main app upgrading instructions');
});

test('release version metadata and automatic release creation/title wiring', async () => {
  const { releaseTitle } = await import('../tools/release/upload.mjs');
  assert.equal(releaseTitle('0.2.0', '1.8.0-canary.20261222081704-f36086c'), 'v0.2.0 (Kimi Code Desktop 1.8.0-canary.20261222081704-f36086c)');
  assert.equal(releaseTitle('0.3.0', '1.9.0'), 'v0.3.0 (Kimi Code Desktop 1.9.0)', 'title helper stays generic for future bumps');
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json version is plain semver');
  const changelog = readFileSync('CHANGELOG.md', 'utf8');
  assert.ok(changelog.includes(`## [${pkg.version}]`), 'CHANGELOG has a section matching package.json version');
  const uploadSrc = readFileSync('tools/release/upload.mjs', 'utf8');
  assert.ok(uploadSrc.includes('if (err.status !== 404) throw err') && uploadSrc.includes('tag_name: tag') && uploadSrc.includes("method: 'POST'"), 'upload creates missing GitHub Release on 404');
  assert.ok(uploadSrc.includes('method: \'PATCH\'') && uploadSrc.includes('name: title'), 'upload keeps release title in sync with upstream tag version');
});

test('commercial surface inventory is fully decided: 9 implemented, 3 kept unchanged, 0 declared', async () => {
  const es = JSON.parse(readFileSync('config/edition-surface.json', 'utf8'));
  const count = (s) => es.signals.filter((x) => x.status === s).length;
  assert.equal(count('implemented'), 9);
  assert.equal(count('unchanged'), 3);
  assert.equal(count('declared'), 0);
  assert.equal(es.signals.find((s) => s.id === 'account-oauth').status, 'unchanged');
  const edition = JSON.parse(readFileSync('overlay/companion/edition/edition.json', 'utf8'));
  assert.equal(edition.features['account.oauth'], true, 'account OAuth login kept enabled');
  assert.equal(edition.features['account.businessMembership'], false);
  assert.equal(edition.features['feedback.upload'], false);
  assert.equal(edition.features['remoteControl'], false);
  const aliases = JSON.parse(readFileSync('overlay/companion/build/aliases.json', 'utf8'));
  assert.equal(aliases.replacements.filter((r) => !r.optional).length, 10, '10 layout-independent base commercial rules (incl. whole updater module stub and PlanUsageCard)');
  assert.equal(aliases.replacements.filter((r) => r.optional).length, 14, '14 cross-version optional rules (4 relocated old + 4 relocated new + 2 PlanUpgradeCard paths + 3 quota-reset + 1 engine telemetry)');
  assert.equal(aliases.replacements.length, 24);
  const updaterRule = aliases.replacements.find((r) => r.upstreamPath === 'apps/desktop/src/main/release/updater.ts');
  assert.ok(updaterRule && !updaterRule.optional && updaterRule.target === 'stubs/updater.ts', 'auto-update guard is a non-optional whole-module L1 alias on release/updater.ts');
  assert.ok(!readFileSync('patches/series', 'utf8').includes('00-edition/0004'), 'fragile lifecycle.ts line patch 0004 is retired from the series');
  const updaterStub = readFileSync('overlay/companion/build/stubs/updater.ts', 'utf8');
  const updaterCode = updaterStub.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/from\s+['"]electron-updater['"]/.test(updaterCode) && !/\bfetch\s*\(/.test(updaterCode), 'updater stub performs no network and does not import electron-updater');
  for (const name of ['UpdateState', 'ReleaseNotes', 'UpdateStatus', 'UpdateCheckResult', 'UPDATE_CHECK_TIMED_OUT', 'UPDATE_CHANNEL_UNAVAILABLE', 'UpdaterLike', 'UpdateController', 'RestartDecision', 'UpdateRestartDeps', 'StartAutoUpdaterDeps', 'updateChannelFromVersion', 'startAutoUpdater', 'fetchReleaseNotes', 'initAutoUpdater', 'getUpdateStatus', 'requestUpdateCheck', 'requestUpdateDownload', 'requestUpdateInstall', 'getUpdateAutoDownload', 'setUpdateAutoDownload']) {
    assert.ok(new RegExp('export\\s+(?:async\\s+)?(?:function|const|interface|type|class|enum)\\s+' + name + '\\b').test(updaterStub), 'updater stub exports ' + name);
  }
  const series = readFileSync('patches/series', 'utf8');
  assert.ok(series.includes('00-edition/0005-keep-business-membership-revocations-from-logging-out.patch'));
  assert.ok(existsSync('patches/00-edition/0005-keep-business-membership-revocations-from-logging-out.patch'));
  const pa = JSON.parse(readFileSync('config/package-assertions.json', 'utf8'));
  assert.ok(JSON.stringify(pa.mustContain).includes('Feedback upload is disabled in Kimi Code Community.'));
  const rendNoStrings = pa.noStringsIn.find((g) => g.where === 'dir:resources/desktop-dist/assets');
  assert.ok(rendNoStrings.strings.includes('membership-revoked-dialog') && rendNoStrings.strings.includes('global-feedback-dialog') && rendNoStrings.strings.includes('qr-sec-count'));
});

test('optional L1 alias rules apply only when upstream file exists (activeReplacementRules)', async () => {
  const { activeReplacementRules } = await import('../overlay/companion/build/index.mjs');
  const rules = [
    { upstreamPath: 'always.ts', target: 'a.ts' },
    { upstreamPath: 'new-only.ts', target: 'b.ts', optional: true },
  ];
  const oldPin = activeReplacementRules(rules, '/fake-root', (p) => String(p).endsWith('always.ts'));
  assert.deepEqual(oldPin.map((r) => r.upstreamPath), ['always.ts'], 'optional rule excluded when upstream file missing');
  const newPin = activeReplacementRules(rules, '/fake-root', () => true);
  assert.deepEqual(newPin.map((r) => r.upstreamPath), ['always.ts', 'new-only.ts'], 'optional rule included when upstream file exists');
});


test('upstream tracks: classification, per-track newest tag, track release tags and titles', async () => {
  const m = await import('../tools/release/tracks.mjs');
  assert.equal(m.trackOfUpstreamTag('kimi-code-desktop@1.8.0'), 'stable');
  assert.equal(m.trackOfUpstreamTag('kimi-code-desktop@1.8.0-canary.20261223053650-fba9543'), 'canary');
  assert.equal(m.trackOfUpstreamTag('kimi-code-desktop@1.8.0-beta.20261223000000-abcdef0'), null);
  const tags = [
    'kimi-code-desktop@1.8.0-canary.20261222081704-f36086c',
    'kimi-code-desktop@1.8.0',
    'kimi-code-desktop@1.7.2',
    'kimi-code-desktop@1.8.0-canary.20261223053650-fba9543',
  ];
  assert.equal(m.selectNewestUpstreamTagForTrack(tags, 'stable'), 'kimi-code-desktop@1.8.0', 'stable track ignores higher/newer canaries');
  assert.equal(m.selectNewestUpstreamTagForTrack(tags, 'canary'), 'kimi-code-desktop@1.8.0-canary.20261223053650-fba9543');
  assert.equal(m.selectNewestUpstreamTagForTrack(['kimi-code-desktop@1.8.0'], 'canary'), null, 'empty track returns null');
  const rt = m.trackReleaseTagForUpstream('kimi-code-desktop@1.8.0-canary.20261223053650-fba9543');
  assert.equal(rt, 'win7-1.8.0-canary.20261223053650-fba9543');
  assert.equal(m.trackOfReleaseTag(rt), 'canary');
  assert.equal(m.trackOfReleaseTag('win7-1.8.0'), 'stable');
  assert.equal(m.trackOfReleaseTag('v0.2.1'), null, 'legacy v* tags are not track releases');
  assert.equal(m.releaseTitleForTrack('0.2.1', 'kimi-code-desktop@1.8.0', 'stable'), 'v0.2.1 (Kimi Code Desktop 1.8.0) [Stable]');
  assert.equal(m.prereleaseFlagForTrack('canary'), true);
  assert.equal(m.prereleaseFlagForTrack('stable'), false);
});

test('track-mode release prune keeps newest release per track only and cleans legacy v* releases', async () => {
  const { selectTrackReleasesToPrune } = await import('../tools/release/prune.mjs');
  const list = [
    { id: 1, tag_name: 'win7-1.8.0', published_at: '2026-12-22T00:00:00Z' },
    { id: 2, tag_name: 'win7-1.8.0-canary.20261221034113-9d2c7ea', published_at: '2026-12-21T00:00:00Z' },
    { id: 3, tag_name: 'win7-1.8.0-canary.20261223053650-fba9543', published_at: '2026-12-23T06:00:00Z' },
    { id: 4, tag_name: 'v0.2.1', published_at: '2026-12-23T07:00:00Z' },
    { id: 5, tag_name: 'v0.2.0', published_at: '2026-12-23T05:00:00Z' },
    { id: 6, tag_name: 'win7-draft', published_at: '2026-12-24T00:00:00Z', draft: true },
  ];
  const plan = selectTrackReleasesToPrune(list, { currentTag: 'win7-1.8.0-canary.20261223053650-fba9543' });
  assert.deepEqual(plan.keep, ['win7-1.8.0', 'win7-1.8.0-canary.20261223053650-fba9543']);
  // Assert exact set regardless of equal timestamps in synthetic fixture
  assert.deepEqual([...plan.prune.map((x) => x.tag_name)].sort(), ['v0.2.0', 'v0.2.1', 'win7-1.8.0-canary.20261221034113-9d2c7ea'].sort(), 'prunes older canary and all legacy non-track releases, keeps one per track');
  assert.ok(!plan.prune.some((x) => x.tag_name === 'win7-draft'), 'drafts never pruned');

  // Race safety: an OLDER upstream build finishing LATER (newer published_at, older canary timestamp) never evicts newer upstream
  const partial = selectTrackReleasesToPrune(list.filter((x) => x.tag_name !== 'win7-1.8.0'), { currentTag: 'win7-1.8.0-canary.20261221034113-9d2c7ea' });
  assert.equal(partial.keep.length, 1);
  assert.ok(partial.keep.includes('win7-1.8.0-canary.20261223053650-fba9543'), 'track keeps latest upstream version by tag version, not completion time or currentTag');
  assert.ok(partial.prune.some((x) => x.tag_name === 'v0.2.1'), 'legacy non-track release pruned once track mode runs');
  assert.ok(!partial.keep.includes('v0.2.1'), 'legacy currentTag never occupies a track slot');
  // Late-finishing older canary with newer published_at still loses to newer upstream canary
  const lateOld = selectTrackReleasesToPrune([
    { id: 21, tag_name: 'win7-1.8.0-canary.20261223053650-fba9543', published_at: '2026-12-23T06:00:00Z' },
    { id: 22, tag_name: 'win7-1.8.0-canary.20261222081704-f36086c', published_at: '2026-12-23T08:00:00Z' },
  ], { currentTag: 'win7-1.8.0-canary.20261222081704-f36086c' });
  assert.deepEqual(lateOld.keep, ['win7-1.8.0-canary.20261223053650-fba9543'], 'late-published older upstream canary does not evict newer upstream canary');
});

test('per-track upstream gate decisions: independent failure pause, already-published skip and self-healing', async () => {
  const g = await import('../tools/ci/upstream-tracks-gate.mjs');
  const base = { headSha: 'repoA', track: 'canary', targetTag: 'kimi-code-desktop@1.8.0-canary.1-a', alreadyPublished: false, force: false };
  assert.equal(g.decideTrack({ ...base, targetTag: null }).run, false);
  assert.equal(g.decideTrack({ ...base, targetTag: 'kimi-code-desktop@1.8.0' }).run, false, 'mismatched track target rejected');
  assert.equal(g.decideTrack(base).run, true, 'missing track release builds');
  assert.equal(g.decideTrack({ ...base, previous: { conclusion: 'failure', headSha: 'repoA' } }).reason, 'previous-run-failed-and-repo-unchanged');
  assert.equal(g.decideTrack({ ...base, previous: { conclusion: 'failure', headSha: 'repoA' } }).run, false, 'failed on unchanged HEAD pauses track');
  assert.equal(g.decideTrack({ ...base, previous: { conclusion: 'failure', headSha: 'repoOLD' } }).run, true, 'new commit on repo re-arms track');
  assert.equal(g.decideTrack({ ...base, previous: { conclusion: 'failure', headSha: 'repoA' }, force: true }).run, true, 'force overrides failure pause');
  assert.equal(g.decideTrack({ ...base, alreadyPublished: true }).reason, 'track-release-already-up-to-date', 'already published track latest skips');

  // Per-track prior run lookup ignores gate-skipped runs and other track jobs
  const runs = [
    { id: 11, status: 'completed', head_sha: 'repoA', created_at: '2026-12-23T03:00:00Z' },
    { id: 10, status: 'completed', head_sha: 'repoA', created_at: '2026-12-23T02:00:00Z' },
  ];
  const jobsByRunId = {
    11: [{ name: 'track-canary', conclusion: 'skipped' }, { name: 'track-stable', conclusion: 'failure' }],
    10: [{ name: 'track-canary', conclusion: 'failure' }, { name: 'track-stable', conclusion: 'success' }],
  };
  assert.deepEqual(g.pickRelevantPriorTrackRun(runs, jobsByRunId, 'canary'), { conclusion: 'failure', headSha: 'repoA', createdAt: '2026-12-23T02:00:00Z' });
  assert.equal(g.pickRelevantPriorTrackRun(runs, jobsByRunId, 'stable').conclusion, 'failure', 'stable previous failure looked up independently');

  const tags = ['kimi-code-desktop@1.8.0', 'kimi-code-desktop@1.8.0-canary.20261223053650-fba9543'];
  const rels = [{
    tag_name: 'win7-1.8.0-canary.20261223053650-fba9543',
    draft: false,
    assets: [{ name: 'kimi-code-win7-0.2.1+upstream-x-win-x64.exe', state: 'uploaded' }],
  }];
  const all = g.decideAllTracks({ tags, releases: rels, headSha: 'repoA', previousByTrack: {}, force: false });
  assert.deepEqual(all.include.map((x) => x.track), ['stable'], 'only missing stable track scheduled when canary latest already published');
  const relsEmpty = [{ tag_name: 'win7-1.8.0-canary.20261223053650-fba9543', draft: false, assets: [] }];
  const heal = g.decideAllTracks({ tags, releases: relsEmpty, headSha: 'repoA', previousByTrack: {}, force: false });
  assert.deepEqual(heal.include.map((x) => x.track).sort(), ['canary', 'stable'], 'empty track release without uploaded installer is not treated as published (self-heals)');
});

test('dual-track upstream-sync workflow wiring matches gate and track prune mode', () => {
  const w = readFileSync('.github/workflows/upstream-sync.yml', 'utf8').replace(/\r\n/g, '\n');
  assert.ok(w.includes('node tools/ci/upstream-tracks-gate.mjs'), 'gate runs per-track gate script');
  assert.ok(w.includes('name: track-${{ matrix.track }}'), 'matrix job names match track-<track> used by pickRelevantPriorTrackRun');
  assert.ok(w.includes('fail-fast: false'), 'one track failing never cancels the other track');
  assert.ok(w.includes('upstream sync --ref "${{ matrix.tag }}" --depth 2000 --write'), 'runner-local upstream.json pinned per track tag with enough depth for 3-way base blobs');
  assert.ok(!w.includes('git push origin'), 'track builds never push pin changes back to main');
  assert.ok(w.includes('release upload --tag "$TAG"') && w.includes('release prune --mode tracks --tag "$TAG"'), 'publishes and prunes in track mode');
  assert.ok(w.includes('build-dist-log-${{ matrix.track }}'), 'per-track log artifact names avoid upload-artifact name collisions');
  assert.ok(w.includes("cron: '7,27,47 * * * *'"), 'gate runs on staggered 20-minute ticks so a single dropped GitHub cron tick cannot stall tracking');
  assert.ok(w.includes('if-no-files-found: ignore'), 'missing build transcript on early failure does not mask the real failure');
  const ciWf = readFileSync('.github/workflows/ci.yml', 'utf8').split(String.fromCharCode(13, 10)).join('\n');
  assert.ok(ciWf.includes('if-no-files-found: ignore'), 'ci.yml transcript upload tolerates early failure before build dist');
});

test('CI workflows: Git upstream release pipeline gates release on build success; ci app skips release on PRs', async () => {
  const gwf = readFileSync('.github/workflows/git-upstream-sync.yml', 'utf8');
  assert.ok(gwf.includes("cron: '47 * * * *'"));
  for (const step of ['git bump-pin', 'git package', 'build dist', 'release upload', 'git push origin']) {
    assert.ok(gwf.includes(step), `git-upstream-sync.yml mentions ${step}`);
  }
  assert.ok(gwf.indexOf('build dist') < gwf.indexOf('release upload'), 'full build runs before release upload');
  assert.ok(gwf.indexOf('release upload') < gwf.indexOf('git push origin'), 'main only advances after release assets publish');
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.ok(ci.includes("if: github.event_name != 'pull_request'"), 'ci.yml publish step does not publish on PRs');
  const { findStandaloneGitAssets } = await import('../tools/release/upload.mjs');
  assert.deepEqual(
    findStandaloneGitAssets([
      { id: 1, name: 'kimi-code-win7-0.2.1+upstream-1.8.0-win-x64.exe' },
      { id: 2, name: 'Git-2.56.1.2-Win7-x64.exe' },
      { id: 3, name: 'PowerShell-7.2.24-win-x64.msi' },
    ]).map((a) => a.id),
    [2],
    'only legacy standalone Git installer assets are selected for cleanup',
  );
  for (const wfText of [ci, gwf, readFileSync('.github/workflows/upstream-sync.yml', 'utf8')]) {
    assert.ok(!wfText.includes('gh release upload'), 'workflows never attach the standalone Git installer to Releases');
    assert.ok(!wfText.includes('git_assets='), 'workflows no longer collect dist/git Git installers for upload');
  }
  for (const wf of [['ci.yml', ci], ['git-upstream-sync.yml', gwf]]) {
    assert.ok(wf[1].includes('release prune --mode tracks'), `${wf[0]} prunes releases in per-track mode after publish`);
    assert.ok(wf[1].indexOf('gh release edit') < wf[1].indexOf('release prune --mode tracks'), `${wf[0]} prune runs after release notes publish`);
    assert.ok(wf[1].includes('keep only the latest release of each upstream track'), `${wf[0]} has a dedicated track-retention step`);
  }
});

test('relocated commercial modules activate the matching path pair per upstream layout', async () => {
  const { activeReplacementRules } = await import('../overlay/companion/build/index.mjs');
  const aliases = JSON.parse(readFileSync('overlay/companion/build/aliases.json', 'utf8'));
  const oldSet = new Set([
    'packages/app-core/src/lib/upgrade.ts',
    'packages/app-core/src/lib/planUsage.ts',
    'packages/app-components/src/settings/PlanUpgradeCard.vue',
    'packages/account/src/managed-feedback.ts',
    'packages/account/src/managed-feedback-upload.ts',
  ]);
  const newSet = new Set([
    'apps/desktop/src/renderer/core/lib/upgrade.ts',
    'apps/desktop/src/renderer/core/lib/planUsage.ts',
    'apps/desktop/src/renderer/features/settings/PlanUpgradeCard.vue',
    'packages/agent-core-v2/src/features/feedback/feedbackClient.ts',
    'packages/agent-core-v2/src/features/feedback/feedbackUploadClient.ts',
  ]);
  const relPaths = (setPaths) => {
    const set = new Set(setPaths);
    return (fullPath) => {
      const p = String(fullPath).split(String.fromCharCode(92)).join('/');
      for (const candidate of set) if (p.endsWith('/' + candidate)) return true;
      return false;
    };
  };
  const quotaCards = [
    'apps/desktop/src/renderer/composables/useQuotaResetCards.ts',
    'apps/desktop/src/renderer/components/settings/QuotaResetCardsSection.vue',
    'apps/desktop/src/renderer/components/settings/QuotaResetHistoryPage.vue',
  ];
  const mainPinActive = activeReplacementRules(aliases.replacements, '/fake-root', relPaths(oldSet)).map((r) => r.upstreamPath);
  assert.equal(mainPinActive.length, 15, 'main pin f36086c activates 10 base + 5 legacy optional rules');
  assert.ok(mainPinActive.some((p) => oldSet.has(p)) && !mainPinActive.some((p) => newSet.has(p)));

  const stable18Active = activeReplacementRules(aliases.replacements, '/fake-root', relPaths(new Set([...oldSet, ...quotaCards]))).map((r) => r.upstreamPath);
  assert.equal(stable18Active.length, 18, '1.8.0 activates 10 base + 5 legacy + 3 quota-reset rules');

  const layout19Base = new Set([...newSet]);
  const canary19Active = activeReplacementRules(aliases.replacements, '/fake-root', relPaths(layout19Base)).map((r) => r.upstreamPath);
  assert.equal(canary19Active.length, 15, '1.9.0 layout without quota-reset cards activates 10 base + 5 new optional rules');
  const canary19Full = activeReplacementRules(aliases.replacements, '/fake-root', relPaths(new Set([...newSet, ...quotaCards]))).map((r) => r.upstreamPath);
  assert.equal(canary19Full.length, 18, '1.9.0 activates 10 base + 5 new + 3 quota-reset rules');
  const engineTelemetryPath = 'apps/desktop/src/engine/telemetry.ts';
  const canary1b73a93 = activeReplacementRules(aliases.replacements, '/fake-root', relPaths(new Set([...newSet, ...quotaCards, engineTelemetryPath]))).map((r) => r.upstreamPath);
  assert.equal(canary1b73a93.length, 19, '1b73a93 activates 10 base + 5 new + 3 quota-reset + engine telemetry = 19 rules');
  assert.ok(canary1b73a93.includes(engineTelemetryPath));
  assert.ok(!canary19Full.includes(engineTelemetryPath), 'earlier 1.9.0 pin without engine/telemetry.ts skips its optional rule');
  assert.ok(canary19Active.includes('packages/agent-core-v2/src/features/feedback/feedbackClient.ts'));
  assert.ok(canary19Active.includes('packages/agent-core-v2/src/features/feedback/feedbackUploadClient.ts'));
  assert.ok(canary19Active.includes('apps/desktop/src/renderer/core/lib/planUsage.ts'));
  assert.ok(!canary19Active.some((p) => oldSet.has(p)), 'legacy app-core/account paths never activate on 1.9.0 tree');
  assert.ok(!activeReplacementRules(aliases.replacements, '/fake-root', relPaths(layout19Base)).some((r) => !r.optional && (oldSet.has(r.upstreamPath) || newSet.has(r.upstreamPath))));
});

test('release prune selection keeps newest two published (non-draft) releases and never over-counts', async () => {
  const { selectReleasesToPrune } = await import('../tools/release/prune.mjs');
  const mk = (tag, published_at, extra = {}) => ({ tag_name: tag, published_at, ...extra });
  const three = [
    mk('v0.1.0', '2026-12-21T13:00:00Z', { prerelease: true }),
    mk('v0.2.1', '2026-12-23T06:00:00Z'),
    mk('v0.2.0', '2026-12-23T05:00:00Z'),
    mk('v9-draft', '2026-12-24T00:00:00Z', { draft: true }),
  ];
  const p = selectReleasesToPrune(three, { keep: 2, currentTag: 'v0.2.1' });
  assert.equal(p.publishedCountBefore, 3, 'prerelease counts as published release; draft does not');
  assert.deepEqual(p.keep, ['v0.2.1', 'v0.2.0'], 'keeps the two newest published releases including non-draft prereleases');
  assert.deepEqual(p.prune.map((x) => x.tag_name), ['v0.1.0'], 'prunes only the oldest published release, never drafts');

  // Deleting from oldest-first leaves newest releases available longest and never exceeds keep on ties
  const ties = [
    mk('v3', '2026-12-23T00:00:00Z', { id: 30 }),
    mk('v2', '2026-12-23T00:00:00Z', { id: 20 }),
    mk('v1', '2026-12-23T00:00:00Z', { id: 10 }),
  ];
  const tp = selectReleasesToPrune(ties, { keep: 2 });
  assert.deepEqual(tp.keep, ['v3', 'v2'], 'deterministic id tie-break for equal timestamps');
  assert.deepEqual(tp.prune.map((x) => x.tag_name), ['v1']);

  // currentTag protection swaps out oldest kept rather than exceeding keep
  const backfill = selectReleasesToPrune(ties, { keep: 2, currentTag: 'v1' });
  assert.equal(backfill.keep.length, 2);
  assert.ok(backfill.keep.includes('v1') && backfill.keep.includes('v3'), 'currentTag protected without exceeding keep');
  assert.deepEqual(backfill.prune.map((x) => x.tag_name), ['v2']);

  // Fewer releases than keep: nothing pruned; invalid keep throws
  assert.equal(selectReleasesToPrune(ties.slice(0, 1), { keep: 2 }).prune.length, 0);
  assert.throws(() => selectReleasesToPrune(ties, { keep: 0 }), /positive integer/);

  const cliSrc = readFileSync('tools/cli.mjs', 'utf8');
  assert.ok(cliSrc.includes("prune: { file: 'release/prune.mjs'"), 'release prune registered in tools/cli.mjs');
});

test('release render: bundled Git version and zero-declared surface summary render cleanly', async () => {
  const { render } = await import('../tools/release/prepare.mjs');
  const surfaces = [
    { id: 'a', title: 't', status: 'implemented', decision: 'alias' },
    { id: 'b', title: 't', status: 'unchanged', decision: 'watch' },
  ];
  const body = render({
    version: '0.1.0',
    upstream: { version: '1.8.0.test', tag: 'kimi-code-desktop@1.8.0.test', commit: 'abc1234def', repository: 'https://github.com/MoonshotAI/kimi-code' },
    git: { tag: 'v2.56.1.windows.2', version: '2.56.1.2' },
    patches: [{ rel: 'x', subject: 's', upstream: 'not-required' }],
    byTopic: { '00-edition': 1 },
    drift: null,
    appliedEdition: null,
    kit: null,
    artifacts: ['work/apps/desktop/dist-app/kimi-code-win7-0.1.0+upstream-1.8.0.test-win-x64.exe'],
    gates: {},
    verdict: '## 当前结论（测试）\n\n结论正文\n\n## 历史\nSUPERSEDED_HISTORY_SENTINEL',
    surfaces,
    statusFindings: [],
  });
  const { isMainInstallerName } = await import('../tools/release/prepare.mjs');
  assert.ok(isMainInstallerName('kimi-code-win7-0.1.0+upstream-1.8.0.test-win-x64.exe', '1.8.0.test'));
  assert.ok(!isMainInstallerName('Git-2.56.1.2-Win7-x64.exe', '1.8.0.test'), 'standalone Git installer is never listed as a release artifact');
  assert.ok(!body.includes('附带独立 Git 安装包') && body.includes('已内嵌进主安装包'));
  assert.ok(body.includes('kimi-code-win7-0.1.0+upstream-1.8.0.test-win-x64.exe') && !body.includes('dist/git/Git-'));
  assert.ok(body.includes('Git for Windows Win7 适配版 `v2.56.1.windows.2`'));
  assert.ok(body.includes('结论正文') && !body.includes('SUPERSEDED_HISTORY_SENTINEL'));
});

test('git-upstream gate prior-run lookup ignores gate-skipped runs so failed runs stay paused', async () => {
  const { pickRelevantPriorRun } = await import('../tools/ci/git-upstream-gate.mjs');
  const runs = [
    { id: 3, status: 'completed', head_sha: 'H', created_at: 't3', conclusion: 'success' },
    { id: 2, status: 'completed', head_sha: 'H', created_at: 't2', conclusion: 'failure' },
    { id: 1, status: 'completed', head_sha: 'H', created_at: 't1', conclusion: 'success' },
  ];
  const jobsByRunId = {
    3: [{ name: 'build-and-release', conclusion: 'skipped' }],
    2: [{ name: 'build-and-release', conclusion: 'failure' }],
    1: [{ name: 'build-and-release', conclusion: 'success' }],
  };
  const prev = pickRelevantPriorRun(runs, jobsByRunId);
  assert.equal(prev.conclusion, 'failure', 'skips the gate-skipped success wrapper and finds the real failed build');
  assert.equal(prev.headSha, 'H');
  const { decideGit } = await import('../tools/ci/git-tag.mjs');
  assert.equal(decideGit({ newest: 'v2.56.2.windows.1', pin: 'v2.56.1.windows.2', headSha: 'H', previous: prev }).run, false);
  assert.equal(decideGit({ newest: 'v2.56.2.windows.1', pin: 'v2.56.1.windows.2', headSha: 'H2', previous: prev }).run, true);
  assert.equal(pickRelevantPriorRun(runs, { 3: [{ name: 'build-and-release', conclusion: 'skipped' }] }), null);
});

test('Git gitconfig cleanup removes credential helper-selector and never silently no-ops', async () => {
  const { cleanGitConfigText } = await import('../tools/git/adapt.mjs');
  const raw = '[core]\r\n\tautocrlf = true\r\n[credential]\r\n\thelper = helper-selector\r\n[filter "lfs"]\r\n\trequired = true\r\n';
  const cleaned = cleanGitConfigText(raw);
  assert.ok(!cleaned.includes('helper-selector'));
  assert.ok(cleaned.includes('[credential]\n\thelper ='));
  assert.ok(cleaned.includes('\tautocrlf = true') && cleaned.includes('required = true'));
  assert.throws(() => cleanGitConfigText('[credential]\n\thelper = !manager\n'), /helper-selector/);
});

test('Git forwarder binary policy rejects host-CRT/api-set imports and code entry points', async () => {
  const { checkBinaryPolicy } = await import('../tools/git/adapt.mjs');
  const pureFwd = { imports: [], delayImportCount: 0, importDirRva: 0, entryRva: 0, exports: [{ name: 'WaitOnAddress', isForward: true }] };
  assert.equal(checkBinaryPolicy(pureFwd, 'forwarder', 'fwd.dll').ok, true, 'pure forwarder passes');
  assert.equal(checkBinaryPolicy({ ...pureFwd, importDirRva: 0x3000 }, 'forwarder', 'decl.dll').ok, false, 'declared non-zero import dir with zero imports fails strict graph reader');
  assert.equal(checkBinaryPolicy({ ...pureFwd, imports: ['api-ms-win-crt-heap-l1-1-0.dll'] }, 'forwarder', 'ci.dll').ok, false, 'CI UCRT CRT import in forwarder fails');
  assert.equal(checkBinaryPolicy({ ...pureFwd, imports: ['msvcrt.dll'] }, 'forwarder', 'm.dll').ok, false, 'msvcrt import in forwarder fails');
  assert.equal(checkBinaryPolicy({ ...pureFwd, entryRva: 0x1200 }, 'forwarder', 'e.dll').ok, false, 'non-zero entry stub fails');
  assert.equal(checkBinaryPolicy({ ...pureFwd, exports: [{ name: 'X', isForward: false }] }, 'forwarder', 'c.dll').ok, false, 'code export in forwarder fails');
  const pureKit = { imports: ['KERNEL32.dll', 'USER32.dll', 'GDI32.dll'], delayImportCount: 0, entryRva: 0, exports: [{ name: 'GetHostNameW', isForward: false }] };
  assert.equal(checkBinaryPolicy(pureKit, 'kit', 'win7fixups.dll').ok, true, 'kit with concrete system imports passes');
  assert.equal(checkBinaryPolicy({ ...pureKit, imports: ['api-ms-win-core-synch-l1-2-0.dll'] }, 'kit', 'k.dll').ok, false, 'kit importing api-set forwarder module fails (cycle guard)');
  assert.equal(checkBinaryPolicy({ ...pureKit, imports: ['ucrtbase.dll'] }, 'kit', 'k2.dll').ok, false, 'kit importing ucrtbase fails');
});

test('Git adaptation source pins root subdir to dot and uses nostdlib entry=0 for forwarders', () => {
  const src = readFileSync('tools/git/adapt.mjs', 'utf8');
  assert.ok(!src.includes("for (const sub of [',',"), 'no bogus comma-named subdirectory in treeDir');
  assert.ok(src.includes("for (const sub of ['.', 'cmd'"), 'root subdir is dot');
  assert.ok(src.includes("'-shared', '-static', '-nostdlib', '-Wl,--entry=0'"), 'forwarder compile uses -nostdlib and entry 0');
});

test('0001 keeps companion workspace registration together; 0005 stays on cross-layout TS files', async () => {
  const p1 = await parsePatch('00-edition/0001-register-companion-packages.patch');
  assert.ok(p1.files.includes('pnpm-workspace.yaml') && p1.files.includes('apps/desktop/package.json') && p1.files.includes('package.json'), '0001 must update pnpm-workspace.yaml, root package.json and apps/desktop/package.json together');
  const raw1 = readFileSync('patches/00-edition/0001-register-companion-packages.patch', 'utf8');
  assert.ok(raw1.includes('+  - companion/*'), '0001 diff adds the companion/* workspace glob');
  assert.ok(raw1.includes('"@kimi-win7/build-plugin": "workspace:*"') && raw1.includes('"@kimi-win7/edition": "workspace:*"'), '0001 diff links companion packages into desktop and the workspace root');
  assert.ok(/"devDependencies": \{\n\+[ \t]+"@kimi-win7\/edition": "workspace:\*",\n[ \t]+"@arethetypeswrong\/cli": "0\.18\.2",\n[ \t]+"@changesets\/changelog-github"/.test(raw1), 'root package.json insertion is anchored above @arethetypeswrong/cli, away from the version line that changes between upstream releases');
  const p5 = await parsePatch('00-edition/0005-keep-business-membership-revocations-from-logging-out.patch');
  assert.ok(!p5.files.includes('packages/app-client/package.json'), '0005 must not edit packages/app-client/package.json (deleted on 1.9.0)');
  assert.ok(p5.files.every((f) => f.endsWith('.ts')), '0005 touches only auth/lifecycle TS files that merge across rename (dependency registration lives in 0001)');
});

test('release upload cleanup removes superseded versioned main installer assets only after new asset is safe', async () => {
  const { findSupersededMainInstallerAssets, findStandaloneGitAssets } = await import('../tools/release/upload.mjs');
  const cur = 'kimi-code-win7-0.2.2+upstream-1.8.0-win-x64.exe';
  const assets = [
    { id: 1, name: cur },
    { id: 2, name: 'kimi-code-win7-0.2.1+upstream-1.8.0-win-x64.exe' },
    { id: 3, name: 'kimi-code-win7-0.2.0+upstream-1.8.0-win-x64.exe' },
    { id: 4, name: 'Git-2.56.1.2-Win7-x64.exe' },
  ];
  assert.deepEqual(findSupersededMainInstallerAssets(assets, cur).map((a) => a.id), [2, 3], 'old version main installers selected, current main asset never selected');
  assert.deepEqual(findStandaloneGitAssets(assets).map((a) => a.id), [4], 'standalone Git cleanup still separate');
  const src = readFileSync('tools/release/upload.mjs', 'utf8');
  const sameIdx = src.indexOf('if (same && argv[\'--force\'] !== true)');
  const uploadIdx = src.indexOf('const body = Readable.toWeb');
  assert.ok(sameIdx !== -1 && uploadIdx !== -1 && sameIdx < uploadIdx);
  const sameBranch = src.slice(sameIdx, uploadIdx);
  assert.ok(sameBranch.includes('findSupersededMainInstallerAssets'), 'already-up-to-date branch also cleans superseded main assets');
  const okIdx = src.indexOf('if (ok) {', uploadIdx);
  assert.ok(src.slice(okIdx, okIdx + 700).includes('findSupersededMainInstallerAssets'), 'post-upload cleanup runs only inside confirmed-ok branch');
});
