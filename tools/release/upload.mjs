// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make release-upload VERSION=0.1.0` — put the installer on the release, through node's own HTTP.
//
// Publishing a patch project means publishing a large binary, and this machine reaches GitHub's upload
// endpoints inconsistently: the CLI git/HTTP client fails TLS through the local proxy and occasionally
// direct, and a 148 MB upload that dies at minute eight leaves a release with no asset and no clear
// error. node's fetch follows HTTP(S)_PROXY, streams the file, and reports the status, so the upload is
// a step of the build instead of a hand-run command that may or may not have worked.
import { createReadStream, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';
import { DIST_DIR } from '../lib/paths.mjs';

/** newest dist artifact matching this version, whatever upstream version it was built against */
function newestArtifact(version) {
  const pattern = new RegExp(`^kimi-code-win7-${version.replace(/\./g, '\\.')}\\+upstream-.*-win-x64\\.exe$`);
  // Two places, in the order `release prepare` already looks: the copied-out artifact under dist/,
  // and the one electron-builder just wrote. CI has only the second — a publish step that looked in
  // dist/ alone reports "no artifact" on a runner that built the thing three steps earlier.
  const searchDirs = [DIST_DIR, resolveRepo('work', 'apps', 'desktop', 'dist-app')];
  const found = [];
  for (const dir of searchDirs) {
    try {
      for (const f of readdirSync(dir)) if (pattern.test(f)) found.push(path.join(dir, f));
    } catch {
      /* that place does not exist here */
    }
  }
  found.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return found[0] ?? null;
}

/** owner/name from the origin remote - the release we publish to is the one this checkout pushes to. */
function repoFromRemote() {
  const r = spawnSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' });
  if (r.status !== 0) fail('no origin remote - cannot tell which repository to publish to');
  const m = /github\.com[:/]([^/]+\/[^/.]+)/.exec(r.stdout.trim());
  if (!m) fail(`origin is not a GitHub remote: ${r.stdout.trim()}`);
  return m[1];
}

function ghToken() {
  // In CI the runner provides a token; on a workstation, gh does.
  const fromEnv = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (fromEnv) return fromEnv;
  const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout.trim()) fail('no GitHub token: set GH_TOKEN/GITHUB_TOKEN or sign in with gh auth login');
  return r.stdout.trim();
}

async function api(token, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...(options.headers ?? {}) },
  });
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}

export async function run(argv) {
  // The version is in this repository's package.json; asking for it on the command line only created a
  // shell-dependent step in CI (VERSION=$(…) is not valid PowerShell, and the runner's default shell
  // is pwsh). --version stays as an override for publishing an older release.
  const version = argv['--version'] ?? argv._?.[0] ?? (await readJson(resolveRepo('package.json'))).version;
  if (typeof version !== 'string' || version.length === 0) {
    fail('usage: node tools/cli.mjs release upload [--version 0.1.0] [--file dist/….exe]');
  }
  // The artifact name carries our version and upstream's, which is exactly the part a hand-typed
  // command gets wrong. Find it instead: the newest matching file under dist/.
  const wanted = argv['--file']
    ? path.resolve(argv['--file'])
    : newestArtifact(version);
  if (!wanted || !statSyncSafe(wanted)) fail(`no artifact for ${version} under dist/ - build the package first, or pass --file`);
  const name = wanted;

  const repo = repoFromRemote();
  const tag = `v${version}`;
  const size = statSync(name).size;
  const localDigest = await sha256(name);
  const assetName = path.basename(name);
  const token = ghToken();

  const release = await (await api(token, `https://api.github.com/repos/${repo}/releases/tags/${tag}`)).json();
  const stale = (release.assets ?? []).filter((a) => a.name === assetName);
  const same = stale.find((a) => a.size === size && a.state === 'uploaded' && String(a.digest ?? '').replace(/^sha256:/, '') === localDigest);
  if (same && argv['--force'] !== true) {
    log(`${assetName}: already on ${tag} (${size} bytes, state=uploaded) - nothing to do (use --force to re-upload)`);
    return { ok: true, uploaded: false, id: same.id };
  }

  const url = `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(stale.length ? `${assetName}.swapping` : assetName)}`;
  // A 148 MB upload over a shared line takes minutes, and "no output" is indistinguishable from a
  // stalled connection - one such upload had to be cancelled because nothing said which it was.
  // Report progress by bytes, and give up on a deadline rather than hanging until the caller does.
  // Measured on this machine: the same asset uploaded at ~500 KB/s five minutes ago and at ~40 KB/s
  // now, so the deadline has to cover a slow link rather than a typical one. A timeout that fires while
  // bytes are still moving would look like a broken upload.
  const timeoutMs = Number(argv['--timeout'] ?? 60 * 60_000);
  let sent = 0;
  let lastReport = 0;
  const progress = new Transform({
    transform(chunk, _encoding, done) {
      sent += chunk.length;
      const now = Date.now();
      if (now - lastReport > 10_000) {
        lastReport = now;
        log(`uploading ${assetName}: ${(sent / 1e6).toFixed(0)} / ${(size / 1e6).toFixed(0)} MB`);
      }
      done(null, chunk);
    },
  });
  const body = Readable.toWeb(createReadStream(name).pipe(progress));
  const response = await fetch(url, {
    method: 'POST',
    duplex: 'half',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/octet-stream',
      'content-length': String(size),
    },
    body,
  });
  const text = await response.text();
  if (!response.ok) fail(`upload failed: HTTP ${response.status}: ${text.slice(0, 300)}`);
  const asset = JSON.parse(text);
  const remoteDigest = String(asset.digest ?? '').replace(/^sha256:/, '');
  const ok =
    asset.size === size && asset.state === 'uploaded' &&
    (remoteDigest === '' || remoteDigest === localDigest);
  if (remoteDigest) log(`sha256 ${localDigest}${remoteDigest === localDigest ? " == asset digest (byte-identical)" : ` != asset digest ${remoteDigest}`}`);
  // GitHub refuses a second asset with the same name (HTTP 422 already_exists), and a superseded
  // build has the same name by design - the version pair is in the file name. So when the release
  // already carries a different byte string under this name, the new one goes up under a temporary
  // name first: the published artifact stays downloadable until the replacement is confirmed.
  if (ok) {
    for (const a of stale) {
      await api(token, `https://api.github.com/repos/${repo}/releases/assets/${a.id}`, { method: 'DELETE' });
      log(`removed the superseded asset ${a.id} (${a.size} bytes)`);
    }
    if (asset.name !== assetName) {
      const renamed = await (await api(token, `https://api.github.com/repos/${repo}/releases/assets/${asset.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: assetName }),
      })).json();
      log(`renamed ${asset.name} -> ${renamed.name}`);
    }
  } else {
    await api(token, `https://api.github.com/repos/${repo}/releases/assets/${asset.id}`, { method: 'DELETE' }).catch(() => {});
    log(`discarded the unconfirmed upload ${asset.id} so the previous asset stays available`);
  }
  log(`${ok ? 'uploaded' : 'UPLOADED BUT NOT CONFIRMED'}: ${assetName} ${size} bytes -> ${tag} (asset ${asset.id}, state=${asset.state}, size=${asset.size})`);
  log(`download: https://github.com/${repo}/releases/download/${tag}/${assetName}`);
  if (!ok) fail(`the uploaded asset does not match (${asset.size} of ${size} bytes, state=${asset.state})`);
  return { ok: true, uploaded: true, id: asset.id, size };
}

/** sha256 of a local file, streamed: these artifacts are ~150 MB. */
function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}
function statSyncSafe(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}
