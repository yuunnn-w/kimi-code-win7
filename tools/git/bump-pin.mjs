// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `node tools/cli.mjs git bump-pin --tag v2.56.1.windows.2` — move the Git for Windows pin in
// modules/git-for-windows-win7/config.json after reading the release's PortableGit x64 asset
// metadata (sha256 from GitHub's asset digest when published, otherwise computed after download).
import { createWriteStream, existsSync, renameSync, statSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fail, log, readJson, sha256File, writeJson, resolveRepo } from '../lib/fsx.mjs';
import { MODULE_DIR, readModuleConfig } from './adapt.mjs';

export function parseGitVersion(tag) {
  const m = /^v(\d+)\.(\d+)\.(\d+)\.windows\.(\d+)$/.exec(String(tag ?? '').trim());
  if (!m) throw new Error(`not a git-for-windows tag: ${tag}`);
  return `${m[1]}.${m[2]}.${m[3]}.${m[4]}`;
}

export function pickPortableGitAsset(assets, version) {
  const list = Array.isArray(assets) ? assets : [];
  const exact = list.find((a) => a?.name === `PortableGit-${version}-64-bit.7z.exe`);
  const fallback = list.find((a) => /^PortableGit-.+-64-bit\.7z\.exe$/.test(a?.name ?? ''));
  const asset = exact ?? fallback;
  if (!asset) throw new Error(`no PortableGit x64 .7z.exe asset in release for version ${version}`);
  if (!asset.browser_download_url || typeof asset.size !== 'number') {
    throw new Error(`asset ${asset.name} lacks browser_download_url or size`);
  }
  return { asset, assetName: asset.name, url: asset.browser_download_url, size: asset.size };
}

export function sha256FromDigest(digest) {
  const m = /^sha256:([0-9a-f]{64})$/i.exec(String(digest ?? '').trim());
  return m ? m[1].toLowerCase() : null;
}

async function downloadAsset(url, dest) {
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  await rm(tmp, { force: true });
  const proxy = process.env.https_proxy || process.env.HTTPS_PROXY || process.env.http_proxy || process.env.HTTP_PROXY || null;
  if (proxy) {
    const r = spawnSync('curl', ['-fsSL', '--retry', '3', '--connect-timeout', '30', '--proxy', proxy, '-o', tmp, url], { stdio: 'inherit', timeout: 900000, windowsHide: true });
    if (r.status === 0 && existsSync(tmp)) {
      renameSync(tmp, dest);
      return dest;
    }
  }
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(900000) });
  if (!res.ok || !res.body) throw new Error(`download ${url} -> HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  renameSync(tmp, dest);
  return dest;
}

async function fetchRelease(repoUrl, tag) {
  const m = /github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/.exec(repoUrl);
  if (!m) throw new Error(`cannot derive owner/repo from ${repoUrl}`);
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || null;
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'kimi-code-win7-git-bump' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com/repos/${m[1]}/releases/tags/${encodeURIComponent(tag)}`, {
    headers,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`GitHub release API for ${tag} -> HTTP ${res.status}`);
  return res.json();
}

export async function bumpGitPin({ tag }) {
  if (!tag) fail('usage: node tools/cli.mjs git bump-pin --tag vX.Y.Z.windows.N');
  process.env.NODE_USE_ENV_PROXY ??= '1';
  const version = parseGitVersion(tag);
  const cfg = await readModuleConfig();
  const release = await fetchRelease(cfg.upstream.repository, tag);
  if (release.draft === true) throw new Error(`release ${tag} is still a draft`);
  const { asset, assetName, url, size } = pickPortableGitAsset(release.assets, version);
  let sha256 = sha256FromDigest(asset.digest);
  if (!sha256) {
    const localFile = resolveRepo('vendor', 'downloads', assetName);
    await downloadAsset(url, localFile);
    const actualSize = statSync(localFile).size;
    if (actualSize !== size) throw new Error(`downloaded size ${actualSize} != GitHub size ${size}`);
    sha256 = await sha256File(localFile);
  }
  cfg.upstream = {
    ...cfg.upstream,
    tag,
    version,
    assetName,
    url,
    size,
    sha256,
  };
  await writeJson(path.join(MODULE_DIR, 'config.json'), cfg);
  log(`git pin updated: ${tag} (${version}, ${assetName}, sha256=${sha256})`);
  return { ok: true, tag, version, assetName, url, size, sha256 };
}

export async function run(argv) {
  return bumpGitPin({ tag: argv['--tag'] });
}
