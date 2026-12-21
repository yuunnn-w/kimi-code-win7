// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make vendor` — fetch the third-party build artifacts the Win7 path depends on, verify their
// sha256, and unpack them into assets/ (committed, small, MIT) or vendor/ (downloaded, larger).
// Network: honours http(s)_proxy, which is how this repo is built behind a proxy.
import { spawnSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readdir } from 'node:fs/promises';
import { exists, fail, log, readJson, sha256File } from '../lib/fsx.mjs';
import { CONFIG, VENDOR_DIR } from '../lib/paths.mjs';

function download(url, target) {
  const r = spawnSync('curl', ['-fsSL', '--retry', '3', '--create-dirs', '-o', target, url], { stdio: 'inherit' });
  if (r.error) fail(`curl is required to fetch vendor artifacts: ${r.error.message}`);
  if (r.status !== 0) fail(`download failed: ${url}`);
}

function unpack(archive, into) {
  if (!/\.(zip|7z)$/i.test(archive)) return false;
  const tries = archive.endsWith('.zip')
    ? [['powershell', ['-NoProfile', '-Command', `Expand-Archive -Force -LiteralPath '${archive}' -DestinationPath '${into}'`]]]
    : [];
  tries.push(['7z', ['x', `-o${into}`, archive]]);
  tries.push(['7za', ['x', `-o${into}`, archive]]);
  for (const [cmd, args] of tries) {
    const r = spawnSync(cmd, args, { stdio: 'inherit', shell: false });
    if (!r.error && r.status === 0) return true;
  }
  return false;
}

export async function run(argv) {
  const manifest = await readJson(CONFIG.vendorManifest);
  const only = argv['--only'];
  const records = {};
  let changed = false;

  for (const artifact of manifest.artifacts) {
    if (only && artifact.name !== only) continue;
    if (artifact.status === 'unresolved') {
      log(`skip ${artifact.name}: ${artifact.notes ?? 'no verified upstream URL yet'}`);
      continue;
    }
    const archive = path.join(VENDOR_DIR, 'downloads', path.basename(artifact.url));
    const targetDir = path.join(VENDOR_DIR, '..', artifact.into);
    const wanted = artifact.extract?.targets ?? [];
    // A target is either a path inside the archive or a bare file name to search for.
    const findTarget = async (wanted) => {
      if (wanted.includes('/') || wanted.includes(path.sep)) {
        const direct = path.join(targetDir, wanted);
        return (await exists(direct)) ? direct : null;
      }
      const stack = [targetDir];
      while (stack.length) {
        const dir = stack.pop();
        for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) stack.push(full);
          else if (entry.name === wanted) return full;
        }
      }
      return null;
    };
    const targetFile = artifact.extract ? await findTarget(wanted[0]) : path.join(targetDir, path.basename(artifact.url));
    if (targetFile && wanted.length && (await Promise.all(wanted.map(findTarget))).every(Boolean)) {
      log(`ok ${artifact.name}: already at ${path.relative(path.resolve('.'), targetFile)}`);
      records[artifact.name] = { sha256: artifact.sha256 ?? null, cached: true };
      continue;
    }
    if (!(await exists(archive))) {
      log(`fetch ${artifact.name}: ${artifact.url}`);
      download(artifact.url, archive);
    }
    const sha = await sha256File(archive);
    if (artifact.sha256 && artifact.sha256 !== sha) {
      fail(`${artifact.name}: sha256 mismatch\n  expected ${artifact.sha256}\n  got      ${sha}\nPin the version deliberately — a silently changed binary is how a release breaks on Win7.`);
    }
    if (!artifact.sha256) {
      artifact.sha256 = sha;
      changed = true;
      log(`recorded sha256 for ${artifact.name}: ${sha}`);
    }
    if (artifact.extract) {
      await mkdir(targetDir, { recursive: true });
      if (!unpack(archive, targetDir)) {
        log(`could not unpack ${archive} — install 7-Zip or copy ${wanted.join(', ')} into ${targetDir} by hand (see assets/README.md)`);
        continue;
      }
      for (const name of wanted) {
        const found = await findTarget(name);
        log(found ? `found ${path.relative(process.cwd(), found)}` : `MISSING after unpack: ${name} (update the manifest entry — the package layout changed)`);
      }
      if (argv['--clean'] !== false) await rm(archive, { force: true });
    }
    records[artifact.name] = { sha256: sha, fetched: artifact.url };
    log(`ok ${artifact.name}`);
  }

  if (changed) {
    await writeFile(CONFIG.vendorManifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    log('vendor/manifest.json updated with the hashes just verified');
  }
  return { ok: true, records };
}
