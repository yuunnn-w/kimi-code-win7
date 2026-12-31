// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for PlanUpgradeCard.vue (packages/app-components/src/settings on
 * <= 1.8.x, apps/desktop/src/renderer/features/settings on 1.9.0+).
 *
 * The upstream card renders a "Free plan" row with an "Upgrade now" button whenever a signed-in
 * account is on the free tier (and whenever the usage fetch returns 402/403). There is no plan to
 * upgrade to in the community edition, so the card renders nothing; openUpgrade() is also a no-op
 * via stubs/upgrade.ts for any remaining caller.
 */

import { defineComponent } from 'vue';

export default defineComponent({
  name: 'PlanUpgradeCard',
  inheritAttrs: false,
  setup() {
    return () => null;
  },
});
