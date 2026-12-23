#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Entry point for every maintainer action. Lazy-imports so `--help` stays instant and a broken
// tool never hides the rest. Usage is printed from the table below, so the table is the docs.
const COMMANDS = {
  doctor: { file: 'doctor.mjs', summary: 'report what this repo needs and what is missing' },
  check: { file: 'check.mjs', summary: 'patch contract + overlay rules + series applies + audits unchanged' },
  upstream: {
    group: {
      sync: { file: 'upstream/sync.mjs', summary: 'fetch the pinned ref into .cache/upstream.git' },
      bump: { file: 'upstream/bump.mjs', summary: 'move the pin forward: verify, then --apply to re-roll the series' },
    },
  },
  work: {
    group: { prepare: { file: 'work/prepare.mjs', summary: 'rebuild work/ = pin + overlay + patch series' } },
  },
  patch: {
    group: {
      lint: { file: 'patch/lint.mjs', summary: 'enforce the patch contract (topics, trailers, naming)' },
      verify: { file: 'patch/verify.mjs', summary: 'classify every patch against a ref: exact / 3way / conflict' },
      reroll: { file: 'patch/reroll.mjs', summary: 'rewrite patches/ from the commits in work/' },
    },
  },
  overlay: { group: { check: { file: 'overlay/check.mjs', summary: 'additive-only + namespace + alias target rules' } } },
  edition: {
    group: {
      'check-stubs': { file: 'edition/check-stubs.mjs', summary: 'every alias target still exports the upstream surface' },
      'check-bundle': { file: 'edition/check-bundle.mjs', summary: 'no commercial fingerprint survived into the built bundle' },
    },
  },
  audit: { file: 'audit/surface.mjs', summary: 'scan commercial (--edition) or win7 (--win7) surfaces and diff vs baseline' },
  build: { file: 'build/run.mjs', summary: 'run a build recipe: build install | app | dist | kit' },
  kit: {
    group: {
      build: { file: 'kit/build.mjs', summary: 'compile the built-in Windows 7 compat kit' },
      install: { file: 'kit/install.mjs', summary: 'copy the kit into the packaged app directory' },
      smoke: { file: 'kit/smoke.mjs', summary: 'compile + run the kit runtime smoke test' },
    },
  },
  win7: {
    group: {
      imports: { file: 'win7/imports.mjs', summary: 'read PE import tables; list what Win7 will refuse' },
      depends: { file: 'win7/depends.mjs', summary: 'run YY.Depends.Analyzer over every shipped binary' },
      symbols: { file: 'win7/symbols.mjs', summary: 'verify the API table against real Windows export dumps' },
      subsystem: { file: 'win7/subsystem.mjs', summary: 'scan or lower the PE subsystem floor (Win7 refuses 10.0 images)' },
      relink: { file: 'win7/relink.mjs', summary: 'retarget unresolvable imports in prebuilt PEs (in-place)' },
      shimimports: { file: 'win7/shimimports.mjs', summary: 're-attribute unresolvable import descriptors onto the kit module' },
      inspect: { file: 'win7/inspect.mjs', summary: 'print what a PE asks of the OS (subsystem floor, guard flags)' },
      procprng: { file: 'win7/procprng.mjs', summary: 'point Chromium\'s checked ProcessPrng lookup at the compat kit module' },
      lookup: { file: 'win7/lookup.mjs', summary: 'point a dynamic GetProcAddress lookup for a Win7-missing API at the compat kit module' },
      useragent: { file: 'win7/useragent.mjs', summary: 'fix Chromium Sec-CH-UA-Platform-Version pre-WIN10 NOTREACHED branch so Win7 reports 0.0.0 instead of int3' },
      graph: { file: 'win7/graph.mjs', summary: 'follow the load chain; report the import that cannot be satisfied' },
      runcheck: { file: 'win7/runcheck.mjs', summary: 'start the images we rewrote and fail on a loader status code' },
      hostprobe: { file: 'win7/hostprobe.mjs', summary: 'drive the real Windows 7 machine over SSH and record the result' },
    },
  },
  "windows-bash": { group: { deps: { file: 'windows-bash/deps.mjs', summary: 'stage msys modules the bundled runtime imports but does not ship' },
      floor: { file: 'windows-bash/floor.mjs', summary: 'apply the measured Windows 7 floor for the bundled shell runtime' } } },
  package: { group: { check: { file: 'package/check.mjs', summary: 'read the packed app.asar and assert what the shipped application contains' },
          'install-check': { file: 'package/installcheck.mjs', summary: 'run the installer, then assert against the tree it produced' },
          manifest: { file: 'package/manifest.mjs', summary: 'fingerprint a packaged tree (path, size, sha256)' },
          'manifest-diff': { file: 'package/manifest.mjs', summary: 'compare two package fingerprints' } } },
  vendor: { group: { fetch: { file: 'vendor/fetch.mjs', summary: 'fetch + sha256-verify third-party build artifacts' }, ucrt: { file: 'vendor/ucrt.mjs', summary: 'extract x64 UCRT DLLs from pinned KB2999226 for local deployment' } } },
  git: { group: { adapt: { file: 'git/adapt.mjs', summary: 'adapt the pinned Git for Windows PortableGit for Windows 7 and verify import gates' }, package: { file: 'git/package.mjs', summary: 'build a standalone Windows installer for the Win7-adapted Git for Windows' }, 'bump-pin': { file: 'git/bump-pin.mjs', summary: 'move the Git for Windows pin to --tag after verifying the PortableGit asset sha256' } } },
  lockfile: { file: 'lockfile/sync.mjs', summary: 'save | use the resolved lockfile of the patched tree' },
  release: { group: { prepare: { file: 'release/prepare.mjs', summary: 'assemble release notes/meta from the pin, series and kit' }, upload: { file: 'release/upload.mjs', summary: 'put the installer on the release and verify the asset size' }, prune: { file: 'release/prune.mjs', summary: 'keep newest releases (per-track mode keeps latest stable + latest canary), verify count' }, 'track-tag': { file: 'release/tracks.mjs', summary: 'print the track release tag (win7-<upstreamVersion>) for current pin or --pin' } } },
  ci: { group: { gate: { file: 'ci/upstream-gate.mjs', summary: 'decide whether upstream-sync should run' } } },
};

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > -1) { const k = arg.slice(0, eq), v = arg.slice(eq + 1); out[k] = k in out ? [].concat(out[k], v) : v; }
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) { const v = argv[++i]; out[arg] = arg in out ? [].concat(out[arg], v) : v; }
      else { if (arg in out) { out[arg] = Array.isArray(out[arg]) ? [...out[arg], true] : [out[arg], true]; } else out[arg] = true; }
    } else {
      out._.push(arg);
    }
  }
  return out;
}

function usage() {
  console.log('kimi-code-win7 — patch project for Kimi Code Desktop (community edition, Windows 7)\n');
  console.log('usage: node tools/cli.mjs <command> [subcommand] [flags]\n');
  for (const [name, entry] of Object.entries(COMMANDS)) {
    if (entry.summary) {
      console.log(`  ${name.padEnd(10)} ${entry.summary}`);
      continue;
    }
    console.log(`  ${name}`);
    for (const [sub, item] of Object.entries(entry.group)) console.log(`    ${sub.padEnd(12)} ${item.summary}`);
  }
  console.log('\n  typical loop:  make sync work check        (is the series still good?)');
  console.log('                 make bump-next               (try the newest upstream tag)');
  console.log('                 make kit build-dist          (build the Windows 7 installer)\n');
  console.log('Flags most tools accept: --ref, --dir, --report-only, --update-baseline, --dry-run.');
}

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') {
    usage();
    return 0;
  }
  const [head, maybeSub, ...rest] = argv;
  const entry = COMMANDS[head];
  if (!entry) {
    console.error(`unknown command: ${head}\n`);
    usage();
    return 2;
  }
  let file;
  let positional = rest;
  // For group commands the sub-command is the selector, not an argument: pass the rest through.
  if (entry.file) {
    file = entry.file;
    positional = argv.slice(1);
  } else {
    const sub = entry.group[maybeSub];
    if (!sub) {
      console.error(`unknown subcommand: ${head} ${maybeSub ?? ''} (have: ${Object.keys(entry.group).join(', ')})`);
      return 2;
    }
    file = sub.file;
  }
  const mod = await import(`./${file}`);
  const args = parseArgs(positional);
  const result = await mod.run(args);
  return result?.ok === false ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    if (error?.userVisible) console.error(`\n${error.message}`);
    else console.error(error);
    process.exit(1);
  },
);
