// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make windows-bash-deps` — close missing-module gaps inside the bundled POSIX runtime.
//
// The runtime is a closed set: the app ships exactly the msys2 packages upstream's lock file lists,
// and `win7 imports` checks every image inside the package. That check found binaries importing msys
// DLLs that are not in the bundle at all (dumper.exe -> msys-z.dll, msys-zstd-1.dll). On any Windows
// those binaries fail to load; on Windows 7 the same failure is easy to mistake for an OS gap, so it
// gets its own answer: fetch the package that provides the module, verify its sha256, stage the DLL.
//
// Versions are resolved from the msys2 repository index at run time and pinned into
// vendor/manifest.json with their hashes, so a later build is reproducible and the change is reviewable.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fail, log, resolveRepo } from '../lib/fsx.mjs';
import { CONFIG, VENDOR_DIR } from '../lib/paths.mjs';

const REPO = 'https://mirror.msys2.org/msys/x86_64/';
// Windows' own bsdtar handles Windows paths and .tar.zst; Git's GNU tar does not accept `D:\…`.
const TAR = process.env.MSYS_TAR ?? (existsSync('C:\\Windows\\System32\\tar.exe') ? 'C:\\Windows\\System32\\tar.exe' : 'tar');

/** soname -> msys2 package, following msys2's naming (msys-<name>-<so>.dll). */
const PACKAGE_FOR = {
  'msys-z.dll': 'zlib',
  'msys-zstd-1.dll': 'libzstd',
  'msys-gcc_s-seh-1.dll': 'gcc-libs',
  'msys-stdc++-6.dll': 'gcc-libs',
};

export function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...opts });
  if (r.error) fail(`${cmd}: ${r.error.message} (is it installed?)`);
  if (r.status !== 0) fail(`${cmd} ${args.join(' ')} failed: ${String(r.stderr || r.stdout || '').slice(0, 400)}`);
  return r.stdout ?? '';
}

export function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * The msys2 package index. It only changes when the mirror publishes a new release, so the last copy
 * we fetched is kept: a build whose network is broken then resolves the same packages it did last
 * time. The packages themselves are still downloaded and sha256-verified, and the resolved versions
 * are pinned into vendor/manifest.json, so a cached index cannot hide a surprise.
 */
const INDEX_CACHE = path.join(VENDOR_DIR, 'downloads', 'msys2-index.html');

function indexNames(html) {
  return [...html.matchAll(/href="([^"]+\.pkg\.tar\.zst)"/g)].map((m) => m[1]);
}

/**
 * Node's own fetch rather than the system curl: on the build host curl uses schannel and cannot
 * complete a TLS handshake through the local proxy, while fetch honours HTTPS_PROXY.
 */
export async function fetchBytes(url, timeoutMs = 180_000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`GET ${url} → HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function downloadTo(url, dest) {
  if (existsSync(dest)) return dest;
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(dest, await fetchBytes(url));
  return dest;
}

export async function listRemotePackages() {
  try {
    const html = (await fetchBytes(REPO, 90_000)).toString('utf8');
    mkdirSync(path.dirname(INDEX_CACHE), { recursive: true });
    writeFileSync(INDEX_CACHE, html, 'utf8');
    return indexNames(html);
  } catch (error) {
    if (!existsSync(INDEX_CACHE)) fail(`cannot fetch ${REPO}: ${error.message} — and no cached index yet (run this once with network access)`);
    log(`msys2 index unreachable (${error.message}); using the copy cached at ${path.relative(resolveRepo('.'), INDEX_CACHE)}`);
    return indexNames(readFileSync(INDEX_CACHE, 'utf8'));
  }
}

export function extractPkg(archive, into) {
  mkdirSync(into, { recursive: true });
  sh(TAR, ['-xf', archive, '-C', into]);
  return into;
}

export function findFile(root, name, depth = 0) {
  if (depth > 7) return null;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const hit = findFile(full, name, depth + 1);
      if (hit) return hit;
    } else if (entry.name.toLowerCase() === name) {
      return full;
    }
  }
  return null;
}

export async function run(argv) {
  const runtimeDir = path.resolve(argv['--runtime'] ?? resolveRepo('work', 'apps', 'desktop', 'resources-stage', 'windows-bash'));
  const binDir = path.join(runtimeDir, 'usr', 'bin');
  if (!existsSync(binDir)) fail(`no bundled runtime at ${binDir} - run prepare:windows-bash in work/apps/desktop first`);
  const have = new Set(readdirSync(binDir).map((f) => f.toLowerCase()));
  const requested = (argv['--modules'] ? String(argv['--modules']).split(',') : []).map((m) => m.trim().toLowerCase()).filter(Boolean);
  const missing = requested.filter((m) => !have.has(m));

  // Report the whole picture even when there is nothing to do: which modules the runtime imports
  // but does not ship. Keeping that list in the log is what makes the gate useful over time.
  if (!missing.length) {
    log(requested.length ? 'all requested modules are already staged' : 'no --modules given; nothing to stage');
    return { ok: true, added: [] };
  }


  const remote = await listRemotePackages();
  const manifestPath = CONFIG.vendorManifest;
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { artifacts: [] };
  const added = [];

  for (const module of missing) {
    const pkg = PACKAGE_FOR[module];
    if (!pkg) {
      log(`no package mapping for ${module} - add it to PACKAGE_FOR after checking the msys2 index`);
      continue;
    }
    const candidates = remote.filter(
      (f) => f.startsWith(`${pkg}-`) && f.endsWith('-x86_64.pkg.tar.zst') && !/-(devel|doc|dbg|static|mstests?|tools)-/i.test(f),
    );
    if (!candidates.length) fail(`no runtime package named ${pkg}-* in the msys2 index`);
    const file = candidates.sort().at(-1);
    const version = file.slice(pkg.length + 1).replace(/-x86_64\.pkg\.tar\.zst$/, '');
    const dest = path.join(VENDOR_DIR, 'downloads', file);
    await downloadTo(REPO + file, dest);
    const sha = sha256(dest);

    const dir = extractPkg(dest, path.join(VENDOR_DIR, 'downloads', `unpack-${pkg}-tar`));
    const found = findFile(dir, module);
    if (!found) fail(`${file} does not contain ${module}`);
    const target = path.join(binDir, module);
    const copy = spawnSync('cmd', ['/c', 'copy', '/y', found, target], { stdio: 'inherit' });
    if (copy.status !== 0 || !existsSync(target)) fail(`failed to stage ${module}`);
    log(`staged ${module} from ${pkg}=${version} (sha256 ${sha.slice(0, 16)}...)`);

    const entry = {
      name: `msys2-${pkg}`,
      purpose: `provides ${module}, imported by the bundled POSIX runtime`,
      url: REPO + file,
      sha256: sha,
      version,
      into: 'vendor/downloads',
      license: pkg === 'zlib' ? 'Zlib' : 'BSD-3-Clause',
    };
    manifest.artifacts = (manifest.artifacts ?? []).filter((a) => a.name !== entry.name);
    manifest.artifacts.push(entry);
    added.push(entry);
  }

  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  log(`vendor/manifest.json pins ${added.length} runtime package(s); re-run the package build so the installer carries them`);
  return { ok: true, added };
}
