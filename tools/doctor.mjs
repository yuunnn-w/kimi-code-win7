// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make doctor` — what this repo needs, and what is missing. Deliberately read-only.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exists, log } from './lib/fsx.mjs';
import { ASSETS_DIR, UPSTREAM_CACHE, VENDOR_DIR, WORK_DIR } from './lib/paths.mjs';
import { findAnalyzer } from './win7/depends.mjs';
import { exportsDir } from './win7/symbols.mjs';

function probe(command, args = ['--version']) {
  // Windows resolves `pnpm`/`npm` through a .cmd shim, which spawnSync will not find without a
  // shell; the build runner uses the same rule.
  const r = spawnSync(command, args, { encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.error) return { ok: false, detail: 'not on PATH' };
  return { ok: r.status === 0, detail: (r.stdout || r.stderr || '').trim().split('\n')[0] };
}

function nodeOk() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return { ok: major > 22 || (major === 22 && minor >= 13), detail: `v${process.versions.node}` };
}

export async function run() {
  const rows = [];
  const add = (name, ok, detail, required) => rows.push({ name, ok, detail, required });

  const node = nodeOk();
  add('node (tools)', node.ok, `${node.detail} — tools need >= 22.13 for ESM + import.meta.dirname`, true);
  const git = probe('git', ['--version']);
  add('git', git.ok, git.detail, true);
  const pnpm = probe('pnpm', ['--version']);
  add('pnpm 10.33 (only to build the app)', pnpm.ok, pnpm.ok ? pnpm.detail : 'install with `corepack enable && corepack prepare pnpm@10.33.0`', false);
  const mingw = probe('x86_64-w64-mingw32-gcc').ok || probe('gcc').ok;
  add('C compiler (only for the compat kit)', mingw, mingw ? 'MinGW-w64 or gcc found' : 'install MinGW-w64, or run inside a Developer Command Prompt for MSVC', false);
  // Ask the tools that use these files where they look, instead of restating a path here: doctor
  // reporting a tool as missing while the gate runs it is how `make vendor` gets run twice.
  const analyzer = findAnalyzer();
  add('YY.Depends.Analyzer', Boolean(analyzer), analyzer ?? 'run `make vendor` (paths are pinned in vendor/manifest.json)', false);

  const cache = await exists(UPSTREAM_CACHE);
  add('upstream cache (.cache/upstream.git)', cache, cache ? 'present' : 'run `make sync`', true);
  const work = await exists(WORK_DIR);
  add('work tree', work, work ? 'present — disposable, rebuild with `make work`' : 'run `make work`', false);
  const vc = await exists(path.join(ASSETS_DIR, 'vc-ltl'));
  add('VC-LTL5 import libs', vc, vc ? 'present' : 'run `make vendor` (see assets/README.md)', false);
  const tables = exportsDir();
  const yy = existsSync(path.join(tables, '6.1.7600.txt'));
  add('YY-Thunks objects and Windows 7 export tables', yy, yy ? tables : 'run `make vendor` (see vendor/README.md)', false);
  const vendor = await exists(VENDOR_DIR);
  add('vendor manifest', vendor, vendor ? 'see vendor/README.md' : 'missing', false);

  let failures = 0;
  log(`build host: ${os.type()} ${os.release()} ${os.arch()}, node ${process.version}`);
  for (const row of rows) {
    if (!row.ok && row.required) failures += 1;
    const mark = row.ok ? '  ok  ' : row.required ? ' MISS ' : ' opt  ';
    log(`${mark} ${row.name}${row.ok ? '' : ` — ${row.detail}`}`);
  }
  log(failures ? `${failures} required item(s) missing` : 'all required tools present');
  return { ok: failures === 0, rows };
}
