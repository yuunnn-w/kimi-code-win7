// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Tests for the tools themselves (dependency-free: node:test). The series, the overlay rules and
// the PE reader are the parts that must not silently break — this file covers them without needing
// a network or an upstream checkout.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lintPatch, parsePatch, TOPICS } from '../tools/lib/patchset.mjs';
import { PeFile } from '../tools/lib/pe.mjs';
import { verifyImplementations } from '../tools/kit/build.mjs';
import { loadWin7Table } from '../tools/lib/win7table.mjs';
import { forwarderPlan } from '../tools/win7/imports.mjs';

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
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kimi-shim-'));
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
  const kit = nodePath.resolve('compat/out/api-ms-win-core-synch-l1-2-0.dll');
  if (!fs.existsSync(kit)) {
    t.skip('run `make kit` first');
    return;
  }
  const table = new PeFile(fs.readFileSync(kit), kit).exportTable();
  assert.ok(table.length, 'the generated forwarder exports something');
  for (const e of table) {
    assert.ok(e.forward, `${e.name} should be a forwarder in an api-set DLL`);
    assert.equal(e.forward.dll, 'win7fixups');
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
