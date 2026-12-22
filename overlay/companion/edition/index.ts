// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Edition accessors, inlined by `__KIMI_EDITION__` (see companion/build/index.mjs).
 *
 * Two rules that keep this from turning into a second config system:
 *   1. there is exactly one source of truth — companion/edition/edition.json; this module only
 *      types it and reads the inlined copy;
 *   2. a feature flag may only hide or replace a *surface*. Behaviour that is required for
 *      correctness on Windows 7 belongs in companion/win7 as a capability, never here.
 */

export interface Identity {
  productName: string;
  displayName: string;
  windowsAppId: string;
  nsisGuid: string;
  userDataDirName: string;
  homeDirName: string;
  upstreamProductName: string;
  mshPlatform: string;
  protocolScheme: string;
  homepageUrl: string;
  docsUrl: string;
  pricingUrl: string | null;
  cdnBase: string | null;
}

/** Upstream values, used whenever no edition is defined (upstream tests, dev without the plugin). */
const UPSTREAM_IDENTITY: Identity = {
  productName: 'kimi-code-desktop',
  displayName: 'Kimi Code',
  windowsAppId: 'com.kimi.code.desktop',
  nsisGuid: '00000000-0000-0000-0000-000000000000',
  userDataDirName: 'Kimi Code',
  homeDirName: '.kimi-code',
  upstreamProductName: 'kimi-code-desktop',
  mshPlatform: 'kimi_code_desktop',
  protocolScheme: 'kimi-code',
  homepageUrl: 'https://kimi.com/code',
  docsUrl: 'https://moonshotai.github.io/kimi-code/',
  pricingUrl: 'https://www.kimi.com/code',
  cdnBase: null,
};

export interface EditionManifest {
  id: string;
  upstreamProduct: string;
  displayName: string;
  edition: string;
  channels: { autoUpdate: boolean; releaseNotesFeed: boolean };
  identity: Identity;
  features: Record<string, boolean>;
  platform: Record<string, unknown>;
}

declare global {
  // Defined by companion/build in both bundles. Optional so tests and the dev server can run
  // without the plugin: without a define, every commercial feature is OFF, which is the safe
  // direction for a build that forgot to apply the edition.
  var __KIMI_EDITION__: EditionManifest | undefined;
}

const FALLBACK: EditionManifest = {
  id: 'unspecified',
  upstreamProduct: 'kimi-code-desktop',
  displayName: 'Kimi Code',
  edition: 'unknown',
  channels: { autoUpdate: false, releaseNotesFeed: false },
  identity: { ...UPSTREAM_IDENTITY },
  features: {},
  platform: {},
};

export function edition(): EditionManifest {
  // Bare identifier, never globalThis.__KIMI_EDITION__: bundler `define` replaces bare identifiers,
  // not property accesses on globalThis (reading globalThis shipped FALLBACK — upstream identity and
  // empty features — in every community bundle). `typeof` is ReferenceError-safe without a define.
  return typeof __KIMI_EDITION__ === 'object' && __KIMI_EDITION__ !== null ? __KIMI_EDITION__ : FALLBACK;
}

/** True when the surface exists in this edition. Unknown keys are false: a typo must hide UI, not show it. */
export function feature(name: string): boolean {
  return edition().features[name] === true;
}

export function identity() {
  return edition().identity;
}

/**
 * Auto-update is the commercial release channel: an update from it replaces the application, so an
 * edition that publishes its own artifacts decides whether the updater runs. A build with no edition
 * manifest injected is not one of ours - there is no opinion here, and upstream behaviour stands.
 */
export function autoUpdateEnabled(): boolean {
  const manifest = edition();
  if (manifest.id === 'unspecified') return true;
  return manifest.channels.autoUpdate === true;
}
