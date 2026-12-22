// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `node tools/cli.mjs vendor ucrt` — extract the x64 UCRT files (ucrtbase.dll + api-ms-win-crt-*.dll)
// from Microsoft's official KB2999226 .msu into vendor/ucrt-x64/ for APPLICATION-LOCAL deployment.
// It never runs dism/msiexec and never touches C:\Windows\System32. The .msu sha256 is pinned in
// vendor/manifest.json and matches Microsoft's download page size (1,010.3 KB / 1,034,556 bytes).
import { mkdir, writeFile, rm, readdir, readFile } from 'node:fs/promises';
import { existsSync, statSync, copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fail, log, readJson, sha256File, resolveRepo } from '../lib/fsx.mjs';
import { PeFile } from '../lib/pe.mjs';

async function walkFiles(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walkFiles(full, out);
    else if (/\.dll$/i.test(e.name)) out.push(full);
  }
  return out;
}

function expandArchive(src, destDir) {
  const expand = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'expand.exe');
  const r = spawnSync(expand, ['-F:*', src, destDir], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  if (r.status !== 0) fail(`expand.exe failed for ${src} -> ${destDir}: ${r.stdout || r.stderr}`);
}

export async function ensureUcrt(outDir) {
  const manifest = await readJson(resolveRepo('vendor', 'manifest.json'));
  const artifact = (manifest.artifacts ?? []).find((a) => a.name === 'kb2999226-ucrt-msu');
  if (!artifact || !artifact.sha256) fail('vendor/manifest.json is missing the pinned kb2999226-ucrt-msu entry');
  const msiPath = path.join(resolveRepo('vendor', 'downloads'), artifact.fileName || 'Windows6.1-KB2999226-x64.msu');
  if (!existsSync(msiPath)) {
    const r = await import('./fetch.mjs').then((m) => m.run({ '--only': 'kb2999226-ucrt-msu' }));
    if (!r || r.ok === false) fail('could not fetch pinned KB2999226 .msu via vendor fetch');
  }
  if (!existsSync(msiPath)) fail(`expected .msu not found at ${msiPath}`);
  const sha = await sha256File(msiPath);
  if (sha !== artifact.sha256) fail(`KB2999226 .msu sha256 mismatch: expected ${artifact.sha256}, got ${sha}`);

  const target = path.resolve(outDir || resolveRepo('vendor', 'ucrt-x64'));
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const scratch = path.join(resolveRepo('.cache'), 'ucrt-extract');
  await rm(scratch, { recursive: true, force: true });
  const step1 = path.join(scratch, 'msu');
  const step2 = path.join(scratch, 'cab');
  await mkdir(step1, { recursive: true });
  await mkdir(step2, { recursive: true });
  expandArchive(msiPath, step1);
  const cab = (await readdir(step1)).find((n) => /^Windows6\.1-KB2999226-x64\.cab$/i.test(n));
  if (!cab) fail('inner Windows6.1-KB2999226-x64.cab not found inside .msu');
  expandArchive(path.join(step1, cab), step2);

  const files = await walkFiles(step2);
  const byName = new Map();
  for (const f of files) {
    const base = path.basename(f).toLowerCase();
    if (!(base === 'ucrtbase.dll' || base.startsWith('api-ms-win-crt-'))) continue;
    let machine = '';
    try { machine = new PeFile(await readFile(f)).ntHeader.machine; } catch { continue; }
    if (machine !== 'x64') continue;
    const st = statSync(f).size;
    if (!byName.has(base) || st > byName.get(base).size) byName.set(base, { file: f, size: st });
  }
  if (!byName.has('ucrtbase.dll') || byName.size < 10) fail(`expected full x64 UCRT set from KB2999226, extracted ${byName.size} names`);

  const entries = [];
  for (const [name, info] of [...byName.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const dest = path.join(target, name);
    copyFileSync(info.file, dest);
    entries.push({ name, size: info.size, sha256: await sha256File(dest) });
  }
  await writeFile(path.join(target, 'manifest.json'), `${JSON.stringify({ source: artifact.url, msuSha256: sha, files: entries }, null, 2)}\n`, 'utf8');
  await rm(scratch, { recursive: true, force: true });
  log(`UCRT x64: ${entries.length} DLL(s), ${entries.reduce((s, e) => s + e.size, 0)} bytes -> ${target} (local deployment only, System32 untouched)`);
  return { ok: true, dir: target, files: entries };
}

export async function run(argv) {
  return ensureUcrt(argv['--out']);
}
