// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for apps/desktop/src/renderer/composables/useDesktopAnnouncement.ts.
 *
 * Upstream's composable fetches a cloud-controlled promotional/operational popup config, preloads
 * remote media, emits analytics and opens external links from a startup popup slot. The community
 * edition has no commercial/operational push popups: evaluate() always resolves to false so the
 * startup popup coordinator never selects this candidate, and no network or analytics call runs.
 *
 * The public surface mirrors the original (enforced by tools/edition/check-stubs.mjs).
 */
import { shallowRef } from 'vue';

export interface DesktopAnnouncementDeps {
  enabled: boolean;
  clientVersion: string;
  openExternal: (url: string) => void;
  inBusinessWorkspace: () => Promise<boolean | null>;
}

export function useDesktopAnnouncement(deps: DesktopAnnouncementDeps) {
  void deps;
  const current = shallowRef<any>(null);

  async function evaluate(): Promise<boolean> {
    return false;
  }

  function show(): void {}

  function clickButton(_button: unknown): void {}

  function dismiss(): void {}

  return { current, evaluate, show, clickButton, dismiss };
}
