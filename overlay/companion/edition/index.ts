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

export interface EditionManifest {
  id: string;
  upstreamProduct: string;
  displayName: string;
  edition: string;
  channels: { autoUpdate: boolean; releaseNotesFeed: boolean };
  identity: {
    productName: string;
    windowsAppId: string;
    userDataDirName: string;
    homepageUrl: string;
    docsUrl: string;
    pricingUrl: string | null;
    cdnBase: string | null;
  };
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
  identity: {
    productName: 'KimiCode',
    windowsAppId: 'com.kimi.code.desktop',
    userDataDirName: 'Kimi Code',
    homepageUrl: 'https://github.com/MoonshotAI/kimi-code',
    docsUrl: 'https://moonshotai.github.io/kimi-code/',
    pricingUrl: null,
    cdnBase: null,
  },
  features: {},
  platform: {},
};

export function edition(): EditionManifest {
  return globalThis.__KIMI_EDITION__ ?? FALLBACK;
}

/** True when the surface exists in this edition. Unknown keys are false: a typo must hide UI, not show it. */
export function feature(name: string): boolean {
  return edition().features[name] === true;
}

export function identity() {
  return edition().identity;
}

export function autoUpdateEnabled(): boolean {
  return edition().channels.autoUpdate === true;
}
