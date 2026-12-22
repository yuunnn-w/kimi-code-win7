// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Build the standalone Win7 Git for Windows NSIS installer from the adapted tree, using the exact
// same makensis binary and NSISDIR environment that electron-builder uses (auto-downloaded on CI).
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fail, log, readJson, sha256File, resolveRepo } from '../lib/fsx.mjs';
import { adaptGit, readModuleConfig, MODULE_DIR } from './adapt.mjs';

async function findGetMakeNsisPath() {
  const pnpmDir = resolveRepo('work', 'node_modules', '.pnpm');
  if (existsSync(pnpmDir)) {
    for (const entry of await readdir(pnpmDir)) {
      if (!entry.startsWith('app-builder-lib@')) continue;
      const outDir = path.join(pnpmDir, entry, 'node_modules', 'app-builder-lib', 'out');
      const candidates = [];
      const walk = async (d) => {
        for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
          const f = path.join(d, e.name);
          if (e.isDirectory()) await walk(f);
          else if (e.name.endsWith('.js')) candidates.push(f);
        }
      };
      await walk(outDir);
      for (const f of candidates) {
        const text = await import('node:fs').then((fs) => fs.promises.readFile(f, 'utf8'));
        if (text.includes('getMakeNsisPath') && (text.includes('exports.getMakeNsisPath') || text.includes('getMakeNsisPath ='))) {
          const mod = await import(pathToFileURL(f).href);
          if (typeof mod.getMakeNsisPath === 'function') return mod.getMakeNsisPath;
        }
      }
    }
  }
  fail('could not find app-builder-lib getMakeNsisPath (run build install in work first)');
}

export async function packageGit(options = {}) {
  const cfg = await readModuleConfig();
  const adapted = await adaptGit();
  const treeDir = adapted.treeDir;
  const outDir = path.resolve(options.outDir || resolveRepo('dist', 'git'));
  await mkdir(outDir, { recursive: true });
  const version = cfg.upstream.version;
  const outFile = path.join(outDir, `Git-${version}-Win7-x64.exe`);
  const scriptFile = path.join(MODULE_DIR, 'nsis', 'installer.nsi');

  const getMakeNsisPath = await findGetMakeNsisPath();
  const nsis = await getMakeNsisPath(undefined, undefined);
  const args = [
    '/NOCD', '/WX', '/V2',
    `/DGIT_SRC_DIR=${treeDir}`,
    `/DOUT_FILE=${outFile}`,
    `/DAPP_VERSION=${version}`,
    `/DAPP_VERSION_NUM=${version.split('.').slice(0, 4).join('.')}`,
    scriptFile,
  ];
  const r = spawnSync(nsis.path, args, {
    encoding: 'utf8',
    timeout: 600000,
    env: { ...process.env, ...(nsis.env ?? {}) },
    windowsHide: true,
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0 || !existsSync(outFile)) fail(`Git Win7 NSIS installer build failed (exit ${r.status})`);

  const sha256 = await sha256File(outFile);
  const size = (await import('node:fs')).statSync(outFile).size;
  const meta = {
    ok: true,
    path: outFile,
    fileName: path.basename(outFile),
    version,
    upstreamTag: cfg.upstream.tag,
    size,
    sha256,
    graphSummary: adapted.summary,
  };
  await writeFile(resolveRepo('dist', 'git-installer.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  log(`Git Win7 standalone installer built: ${outFile} (${size} bytes, sha256 ${sha256})`);
  return meta;
}

export async function run(argv) {
  return packageGit({ outDir: argv['--out-dir'] });
}
