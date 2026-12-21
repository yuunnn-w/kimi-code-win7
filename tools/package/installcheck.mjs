// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make package-install-check` — run the installer we actually ship, then assert against the tree it
// produces.
//
// Everything else in the pipeline checks `win-unpacked/`, the directory electron-builder assembled.
// The deliverable is the .exe a user double-clicks: NSIS decides what gets copied, whether a
// per-user install needs elevation, and whether the paths inside the archive survive. A release
// claim about "the installer" is only tested here. `win7 runcheck` starts the unpacked binaries;
// this starts the package.
import { mkdirSync, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';
import { findArtifact } from '../lib/artifact.mjs';
import { run as packageCheck } from './check.mjs';

export async function run(argv) {
  const version = argv['--version'] ?? (await readJson(resolveRepo('package.json'))).version;
  const installer = argv['--installer'] ? path.resolve(argv['--installer']) : findArtifact(version);
  if (!installer || !existsSync(installer)) {
    fail(`no installer for ${version} - build the package first (\`make build dist\`) or pass --installer`);
  }
  const work = argv['--into'] ? path.resolve(argv['--into']) : resolveRepo('.cache', 'install-check');
  rmSync(work, { recursive: true, force: true });
  const target = path.join(work, 'installed');
  mkdirSync(target, { recursive: true });

  log(`installer: ${installer.replace(/\\/g, '/')} (${statSync(installer).size} bytes)`);
  // NSIS wants /D= last and unquoted; the directory we use has no spaces by construction.
  const started = Date.now();
  const r = spawnSync(installer, ['/S', `/D=${target}`], { stdio: 'inherit', windowsHide: true });
  if (r.error) fail(`could not run the installer: ${r.error.message}`);
  if (r.status !== 0) fail(`the installer exited with ${r.status} after ${((Date.now() - started) / 1000).toFixed(1)}s — a user would see this too`);
  log(`silent install finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);

  const exe = path.join(target, 'KimiCodeCommunity.exe');
  if (!existsSync(exe)) fail('the installer reported success but KimiCodeCommunity.exe is not in the target directory');

  // The same bytes, through the package rather than copied by hand. If they differ, the artifact we
  // publish is not the artifact the other gates looked at.
  const unpacked = resolveRepo('work', 'apps', 'desktop', 'dist-app', 'win-unpacked', 'KimiCodeCommunity.exe');
  if (existsSync(unpacked)) {
    const a = statSync(exe).size;
    const b = statSync(unpacked).size;
    if (a !== b) fail(`installed KimiCodeCommunity.exe is ${a} bytes, the built one is ${b} — the package did not carry the verified binary`);
    log(`  installed executable matches the built one (${a} bytes)`);
  }

  let problems = 0;
  try {
    await packageCheck({ ...argv, '--dir': target });
  } catch (error) {
    // package-check already printed the failing assertions; keep the reason out of the stack trace.
    problems = String(error.message).split('\n')[0];
  }

  // The point of installing: the product the user has is this tree, not win-unpacked. The runtime
  // probes (bundled shell from a neutral directory, the app staying alive and writing its own log,
  // the PTY path through the shipped node-pty) run against the installed files, which is as close to
  // the real-machine check as a build host can get.
  if (!problems && argv['--no-runcheck'] !== true) {
    try {
      const { run: runcheck } = await import('../win7/runcheck.mjs');
      const rc = await runcheck({ ...argv, '--dir': target });
      if (rc && rc.ok === false) problems = `win7 runcheck against the installed tree reported ${rc.failed ?? 'a failure'}`;
    } catch (error) {
      problems = `win7 runcheck against the installed tree: ${String(error.message).split('\n')[0]}`;
    }
  }

  // Leave the machine as we found it — and do not let the tidying decide the verdict. NSIS copies its
  // uninstaller to a temp path and returns before the directory is released, so the first rm usually
  // fails with EPERM while nothing is wrong with the install.
  const uninstaller = readdirSync(target).find((name) => /^Uninstall .*\.exe$/i.test(name));
  if (uninstaller) {
    const u = spawnSync(path.join(target, uninstaller), ['/S'], { stdio: 'ignore', windowsHide: true });
    log(`uninstalled via ${uninstaller}: exit ${u.status ?? 'unknown'}`);
  } else {
    log('note: no uninstaller found in the installed tree');
  }
  if (problems) fail(`the installed application does not match config/package-assertions.json: ${problems}`);
  removeTree(work);
  log('install-check: the shipped installer produces the application we assert about');
  return { ok: true, target };
}

const sleep = (ms) => { const end = Date.now() + ms; while (Date.now() < end) {} };

function removeTree(dir) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return true;
    } catch (error) {
      if (error.code !== 'EPERM' && error.code !== 'EBUSY') throw error;
      sleep(500);
    }
  }
  log(`note: ${dir.replace(/\\/g, '/')} is still held by the uninstaller — it is under .cache/ and disposable`);
  return false;
}
