// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Where a build of this version actually is. Two places, in one list, because the workstation and
// the runner are not the same machine: a person copies the artifact into dist/ to publish it by hand,
// CI publishes the file electron-builder just wrote. A finder that looks in one place made a green
// build fail to publish (`no artifact for 0.1.0 under dist/`).
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { resolveRepo } from './fsx.mjs';
import { DIST_DIR } from './paths.mjs';

export function artifactSearchDirs() {
  return [DIST_DIR, resolveRepo('work', 'apps', 'desktop', 'dist-app')];
}

/** newest installer matching this version, whatever upstream version it was built against */
export function findArtifact(version) {
  const pattern = new RegExp(`^kimi-code-win7-${version.replace(/\./g, '\\.')}\\+upstream-.*-win-x64\\.exe$`);
  const found = [];
  for (const dir of artifactSearchDirs()) {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) if (pattern.test(name)) found.push(path.join(dir, name));
  }
  found.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return found[0] ?? null;
}
