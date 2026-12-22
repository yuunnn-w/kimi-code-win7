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
  // Default: /KIMI_NO_PS72 keeps build hosts clean. Pass --with-ps72 to exercise the full
  // default install path including PowerShell 7.2.24 into C:\Program Files\PowerShell\7.
  const withPs72 = argv['--with-ps72'] === true;
  const withGit = argv['--with-git'] === true;
  const installArgs = ['/S'];
  if (!withPs72) installArgs.push('/KIMI_NO_PS72');
  if (!withGit) installArgs.push('/KIMI_NO_GIT');
  installArgs.push(`/D=${target}`);  const r = runNsis(installer, installArgs);
  if (r.error) fail(`could not run the installer: ${r.error.message}`);
  if (r.status !== 0) fail(`the installer exited with ${r.status} after ${((Date.now() - started) / 1000).toFixed(1)}s — a user would see this too`);
  log(`silent install finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);

  const exe = path.join(target, 'KimiCodeCommunity.exe');
  if (!existsSync(exe)) fail('the installer reported success but KimiCodeCommunity.exe is not in the target directory');
  if (withGit) {
    const gitExe = path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Git', 'cmd', 'git.exe');
    if (!existsSync(gitExe)) fail('--with-git requested but bundled Git was not installed to ' + gitExe);
    const gv = spawnSync(gitExe, ['--version'], { encoding: 'utf8', windowsHide: true });
    log(`bundled Git verified after default install: ${String(gv.stdout).trim()} (exit ${gv.status})`);
    if (gv.status !== 0) fail('bundled git --version failed: ' + gv.stderr);
  }
  if (withPs72) {
    const pwsh = path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe');
    if (!existsSync(pwsh)) fail('--with-ps72 was requested, but the default install did not produce ' + pwsh);
    const v = spawnSync(pwsh, ['-NoLogo', '-NoProfile', '-Command', 'Write-Output $PSVersionTable.PSVersion.ToString()'], { encoding: 'utf8', windowsHide: true });
    log(`bundled PowerShell 7 verified after default install: ${String(v.stdout).trim()} (exit ${v.status})`);
    if (v.status !== 0 || !String(v.stdout).includes('7.2.24')) fail('unexpected bundled PowerShell version: ' + v.stdout);
  }

  // Comparing bytes with a local build only means something when this installer came from that
  // build. Passing --against makes it an assertion; without it, a foreign artifact (the one CI
  // published, which is what users download) only gets a note - the content assertions below are
  // what prove the package is honest, and they run the same way either way.
  const against = argv['--against'] ? path.resolve(argv['--against']) : null;
  const built = against ?? resolveRepo('work', 'apps', 'desktop', 'dist-app', 'win-unpacked', 'KimiCodeCommunity.exe');
  if (against || existsSync(built)) {
    const a = statSync(exe).size;
    const b = existsSync(built) ? statSync(built).size : -1;
    if (a !== b) {
      const message = `installed KimiCodeCommunity.exe is ${a} bytes, ${built.replace(/\\/g, '/')} is ${b}`;
      if (against) fail(`${message} — this installer did not come from the build tree it is compared with`);
      log(`note: ${message} — the byte comparison is skipped for an installer this machine did not build`);
    } else {
      log(`  installed executable matches the built one (${a} bytes)`);
    }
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
    const u = runNsis(path.join(target, uninstaller), ['/S'], 'ignore');
    log(`uninstalled via ${uninstaller}: exit ${u.status ?? 'unknown'}`);
  } else {
    log('note: no uninstaller found in the installed tree');
  }
  if (problems) {
    // On a failure the installed tree is the evidence; deleting it turns a diagnosable red into a
    // recreated 40-minute build. --keep preserves it for a pass as well.
    const kept = path.join(work, 'installed');
    log(`kept the installed tree for inspection: ${kept.replace(/\\/g, '/')}`);
    fail(`the installed application does not match config/package-assertions.json: ${problems}`);
  }
  if (argv['--keep'] !== true) removeTree(work);
  else log(`--keep: left ${work.replace(/\\/g, '/')} in place`);
  log('install-check: the shipped installer produces the application we assert about');
  return { ok: true, target };
}

// per-machine installs carry requireAdministrator in the NSIS manifest; /KIMI_NO_PS72 and /KIMI_NO_GIT
// keep this build-host check from installing real PowerShell 7 or Git into C:\Program Files on the host.
function isElevated() {
  return spawnSync('net', ['session'], { stdio: 'ignore', windowsHide: true }).status === 0;
}

function runNsis(exe, args, stdio = 'inherit') {
  if (isElevated() || process.platform !== 'win32') {
    return spawnSync(exe, args, { stdio, windowsHide: true });
  }
  const script = "$p = Start-Process -FilePath '" + exe.replace(/'/g, "''") + "' -ArgumentList @(" + args.map((a) => "'" + a.replace(/'/g, "''") + "'").join(',') + ") -Verb RunAs -Wait -PassThru; Write-Output $p.ExitCode";
  const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 600000, windowsHide: true });
  const lines = String(r.stdout ?? '').trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const code = Number(lines.at(-1));
  return { status: r.status === 0 && Number.isInteger(code) ? code : (r.status ?? 1), error: r.error, stderr: r.stderr };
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
