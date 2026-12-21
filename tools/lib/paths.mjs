// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Repo layout contract. If a path convention changes, it changes here and in docs/architecture.md.
import path from 'node:path';
import { resolveRepo } from './fsx.mjs';

export const CACHE_DIR = resolveRepo('.cache');
export const UPSTREAM_CACHE = path.join(CACHE_DIR, 'upstream.git');
export const WORK_DIR = resolveRepo('work');
export const PATCHES_DIR = resolveRepo('patches');
export const OVERLAY_DIR = resolveRepo('overlay');
export const ASSETS_DIR = resolveRepo('assets');
export const VENDOR_DIR = resolveRepo('vendor');
export const DIST_DIR = resolveRepo('dist');
export const REPORTS_DIR = resolveRepo('reports');
export const COMPAT_DIR = resolveRepo('compat');

/**
 * Namespaces this project owns inside the work tree. Anything under these paths comes from
 * overlay/ and must never be created by a patch; upstream changes under them would be a bug.
 */
export const COMPANION_ROOTS = ['companion/'];

export const CONFIG = {
  upstream: resolveRepo('upstream.json'),
  edition: path.join(OVERLAY_DIR, 'companion', 'edition', 'edition.json'),
  win7Missing: resolveRepo('config', 'win7-missing.json'),
  auditEditionSurface: resolveRepo('config', 'edition-surface.json'),
  auditWin7Surface: resolveRepo('config', 'win7-surface.json'),
  win7RunProbes: resolveRepo('config', 'win7-run-probes.json'),
  vendorManifest: resolveRepo('vendor', 'manifest.json'),
  packageAssertions: resolveRepo('config', 'package-assertions.json'),
  reports: {
    sync: path.join(REPORTS_DIR, 'sync.json'),
    patchDrift: path.join(REPORTS_DIR, 'patch-drift.json'),
    editionSurface: path.join(REPORTS_DIR, 'edition-surface.json'),
    win7Surface: path.join(REPORTS_DIR, 'win7-surface.json'),
    win7Symbols: path.join(REPORTS_DIR, 'win7-symbols.json'),
    win7ShimReport: path.join(REPORTS_DIR, 'win7-shimimports.json'),
    baselineEditionSurface: path.join(REPORTS_DIR, 'baseline', 'edition-surface.json'),
    baselineWin7Surface: path.join(REPORTS_DIR, 'baseline', 'win7-surface.json'),
  },
};
