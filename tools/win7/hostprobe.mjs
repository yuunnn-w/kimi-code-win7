// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make win7-hostprobe …` — drive the Windows 7 machine over SSH from this repo.
//
// The point is that the real-host test is a repeatable command with a recorded output, not a
// notebook. Everything it does is non-destructive and needs no admin: it snapshots the identity
// surfaces (userData, engine home, uninstall entries, protocol handlers), installs the community
// build into its own directory, launches it in the interactive session through Task Scheduler
// (an SSH session on Windows is session 0, where a GUI process cannot appear), and collects what
// the app wrote.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fail, log, resolveRepo, sha256File, timestamp } from '../lib/fsx.mjs';
import { REPORTS_DIR, WORK_DIR } from '../lib/paths.mjs';

const HOST = process.env.WIN7_HOST ?? 'azusa@192.168.0.107';
const DEST = process.env.WIN7_DEST ?? 'D:\\Code\\kimi-code-win7';

function sh(cmd) {
  const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15', HOST, cmd], {
    encoding: 'latin1', // the Win7 console answers in the system codepage; keep bytes readable
    maxBuffer: 32 * 1024 * 1024,
    timeout: Number(process.env.WIN7_HOST_STEP_TIMEOUT_MS ?? 240000),
  });
  if (r.error) fail(`ssh failed: ${r.error.message}`);
  return `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
}

function copy(local, remote) {
  // scp parses backslashes in the local argument as escapes; forward slashes work on both sides.
  const src = local.replace(/\\/g, '/');
  const dst = remote.replace(/\\/g, '/');
  const r = spawnSync('scp', ['-o', 'BatchMode=yes', '-O', src, `${HOST}:${dst}`], { stdio: 'inherit' });
  if (r.status !== 0) fail(`scp failed for ${local}`);
}

function probe(step) {
  return sh(`"${DEST}\\probe.cmd" ${step}`);
}

const STEPS = ['snapshot', 'install', 'kit', 'shell', 'terminal', 'gui', 'start', 'launch', 'fingerprint', 'events', 'collect', 'cleanup'];

export async function run(argv) {
  const action = argv._?.[0] ?? 'all';
  const installer = argv['--installer']
    ? resolveRepo(argv['--installer'])
    : findInstaller();
  // A real-machine result is only evidence about the bytes it ran on. Record the digest in the report
  // header so "the host probe passed" can always be tied to a specific artifact - including the one
  // published on the release, which is what a user installs.
  const installerSha = installer && existsSync(installer) ? await sha256File(installer) : null;

  log(`host: ${HOST}  dest: ${DEST}`);
  if (installerSha) log(`installer: ${path.basename(installer)} sha256 ${installerSha}`);
  const sections = [];
  const stamp = timestamp().replace(/[:.]/g, '-');
  const outFile = path.join(REPORTS_DIR, 'manual', `win7-hostprobe-${stamp}.md`);
  const writeReport = () => {
    mkdirSync(path.dirname(outFile), { recursive: true });
    writeFileSync(outFile, [
      `# Windows 7 host probe — ${timestamp()}`,
      '',
      `host \`${HOST}\` · dest \`${DEST}\` · installer \`${installer ? path.basename(installer) : 'none'}\` sha256 \`${installerSha ?? 'unknown'}\``,
      '',
      `steps recorded: ${sections.map((s) => s.name).join(' → ') || 'none'}`,
      '',
      // A probe that could not reach the host is a different fact from a probe that ran and
      // reported a failure; say which one the reader is looking at.
      ...sections.flatMap((s) => [`## ${s.name}${s.text.match(/ssh: |Connection (timed out|refused|reset)|Read from remote host/) ? ' — host unreachable, step did not run' : ''}`, '', '```', s.text, '```', '']),
    ].join('\n'), 'utf8');
  };
  // Write after every step: the machine under test powers off without warning, and a report that
  // exists only at the end loses whatever the run already proved.
  const record = (name, text) => {
    sections.push({ name, text });
    writeReport();
    log(`\n----- ${name} -----\n${text}`);
  };

  if (action === 'check' || action === 'all') {
    record('facts', sh('ver & echo arch=%PROCESSOR_ARCHITECTURE% & echo sp=%SERVICEPACKMAJORVERSION%'));
  }
  if (action === 'push' || action === 'all') {
    sh(`if not exist "${DEST}" mkdir "${DEST}"`);
    sh(`if not exist "${DEST}\\kit" mkdir "${DEST}\\kit"`);
    // The kit is uploaded as a unit: its smoke test loads an api-set forwarder by path, which only
    // proves something on a system whose apisetschema does not know that name — Windows 7.
    for (const f of kitFiles()) copy(resolveRepo('compat', 'out', f), `${DEST}\\kit\\${f}`);
    copy(resolveRepo('tests', 'smoke', 'win7', 'probe.cmd'), `${DEST}\\probe.cmd`);
    if (installer) {
      log(`uploading ${path.basename(installer)} (${Math.round(statSync(installer).size / 1e6)} MB) — a few minutes on a LAN`);
      copy(installer, `${DEST}\\installer.exe`);
    } else {
      log('no installer found under dist/ — skipping upload (build first, or pass --installer)');
    }
  }
  if (action === 'probe' || action === 'all') {
    for (const step of STEPS) record(step, probe(step));
  }
  if (action === 'run') {
    const requested = argv['--steps']
      ? String(argv['--steps']).split(',').map((s) => s.trim()).filter(Boolean)
      : [argv['--step']];
    for (const step of requested) {
      if (!STEPS.includes(step)) fail(`--step/--steps entries must be one of ${STEPS.join(' | ')}`);
      record(step, probe(step));
    }
  }

  writeReport();
  log(`\nreport: ${path.relative(resolveRepo('.'), outFile).replace(/\\/g, '/')} (${sections.length} section(s))`);
  return { ok: true, host: HOST, sections: sections.length, report: outFile };
}

function kitFiles() {
  const dir = resolveRepo('compat', 'out');
  if (!existsSync(dir)) return [];
  const wanted = readdirSync(dir).filter((f) => /\.(dll)$/.test(f));
  const smoke = readdirSync(dir).find((f) => f === 'kit-smoke.exe');
  return smoke ? [...wanted, smoke] : wanted;
}

/**
 * The installer to test: the newest one this repository produced - in dist/ or straight from the
 * package build. Taking "the first name that matches" tested a stale artifact after a rebuild, and a
 * real-machine result only means something if it says which bytes were run: the report names the
 * file, so the file has to be the current one.
 */
function findInstaller() {
  const dirs = [resolveRepo('dist'), path.join(WORK_DIR, 'apps', 'desktop', 'dist-app')];
  const found = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (/-win-x64\.exe$/.test(f)) found.push(path.join(dir, f));
  }
  found.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return found[0] ?? null;
}
