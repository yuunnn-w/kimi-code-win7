// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make windows-bash-floor` — apply the measured Windows 7 floor for the bundled shell runtime.
//
// Some third-party runtimes stop supporting Windows 7 upstream. Rather than rewriting their
// binaries (their import directories often have no room left), the pinned older package is staged
// over the bundle: a data change with a hash, reviewable in vendor/manifest.json, listed in
// config/windows-bash-win7.json with the measurement that justifies it.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';
import { CONFIG, VENDOR_DIR } from '../lib/paths.mjs';
import { extractPkg, findFile, listRemotePackages, sh, sha256 } from './deps.mjs';

const FLOOR_CONFIG = resolveRepo('config', 'windows-bash-win7.json');

export async function run(argv) {
  const runtimeDir = path.resolve(argv['--runtime'] ?? resolveRepo('work', 'apps', 'desktop', 'resources-stage', 'windows-bash'));
  const binDir = path.join(runtimeDir, 'usr', 'bin');
  if (!existsSync(binDir)) fail(`no bundled runtime at ${binDir} - run prepare:windows-bash first`);
  if (!existsSync(FLOOR_CONFIG)) { log('no config/windows-bash-win7.json - nothing to override'); return { ok: true, applied: [] }; }
  const plan = (await readJson(FLOOR_CONFIG)).replaces ?? [];
  if (!plan.length) { log('the floor list is empty'); return { ok: true, applied: [] }; }
  const remote = listRemotePackages();
  const manifestPath = CONFIG.vendorManifest;
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { artifacts: [] };
  const applied = [];

  for (const entry of plan) {
    const candidates = remote.filter((f) => f.startsWith(`${entry.package}-`) && f.endsWith('-x86_64.pkg.tar.zst') && !/-(devel|doc|dbg|static)-/i.test(f));
    if (!candidates.length) fail(`no package matching ${entry.package}-* in the msys2 index - update config/windows-bash-win7.json`);
    const file = candidates.sort().at(-1);
    const version = file.slice(entry.package.length + 1).replace(/-x86_64\.pkg\.tar\.zst$/, '');
    const dest = path.join(VENDOR_DIR, 'downloads', file);
    sh('curl', ['-fsSL', '--retry', '3', '-o', dest, `https://mirror.msys2.org/msys/x86_64/${file}`]);
    const sha = sha256(dest);
    const dir = extractPkg(dest, path.join(VENDOR_DIR, 'downloads', `floor-${entry.package}-tar`));
    for (const rel of entry.provides ?? [path.posix.join('usr/bin', entry.module)]) {
      const src = findFile(dir, path.posix.basename(rel));
      if (!src) fail(`${file} does not contain ${rel}`);
      const target = path.join(binDir, path.posix.basename(rel));
      const before = existsSync(target) ? readFileSync(target).length : 0;
      const copy = sh('cmd', ['/c', 'copy', '/y', src, target]);
      if (!existsSync(target)) fail(`failed to stage ${rel}`);
      log(`staged ${path.posix.basename(rel)} from ${entry.package}=${version} (${before} -> ${readFileSync(target).length} bytes)`);
    }
    manifest.artifacts = (manifest.artifacts ?? []).filter((a) => a.name !== `msys2-floor-${entry.package}`);
    manifest.artifacts.push({
      name: `msys2-floor-${entry.package}`,
      purpose: `Windows 7 floor for the bundled shell runtime: ${entry.reason ?? ''}`.trim(),
      url: `https://mirror.msys2.org/msys/x86_64/${file}`,
      sha256: sha,
      version,
      into: 'vendor/downloads',
      license: 'GPL-3.0-or-later (msys2 runtime)',
    });
    applied.push({ package: entry.package, version, sha256: sha });
  }

  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  log(`windows-bash-floor: ${applied.length} package(s) staged; re-run the package build so the installer carries them`);
  for (const a of applied) log(`  ${a.package}=${a.version} sha256=${a.sha256.slice(0, 16)}...`);
  return { ok: true, applied };
}

export { readdirSync };
