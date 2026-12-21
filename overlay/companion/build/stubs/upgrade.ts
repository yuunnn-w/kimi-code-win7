// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for `packages/app-core/src/lib/upgrade.ts`.
 *
 * Selected by companion/build/aliases.json at bundle time — no upstream line is edited.
 * The public surface mirrors the original exactly (tools/edition/check-stubs.mjs enforces it),
 * because app-core re-exports this file through its `lib` barrel.
 *
 * Types are deliberately structural (only the fields this file would read): an upstream type
 * change then cannot break the community build, and there is no import edge back into app-core.
 */

type RegionLike = string | null;

export function setUpgradeRegion(region: RegionLike): void {
  void region;
}

export function setUpgradeRegionProbe(probe: (() => Promise<RegionLike>) | null): void {
  void probe; // no upgrade destination to resolve a region for
}

export async function resolveUpgradeRegion(probe: () => Promise<RegionLike>): Promise<void> {
  void probe;
  return undefined;
}

/** Kept because callers deep-link it from menus; it points at the docs, never at a store. */
export function getUpgradeUrl(_section?: 'pricing'): string {
  const edition = (globalThis as { __KIMI_EDITION__?: { identity?: { docsUrl?: string } } }).__KIMI_EDITION__;
  return edition?.identity?.docsUrl ?? 'https://moonshotai.github.io/kimi-code/';
}

/** No plan to buy, so this is an explicit no-op: the call sites stay, the paywall does not. */
export function openUpgrade(_section?: 'pricing'): void {
  return undefined;
}
