// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for apps/desktop/src/renderer/components/settings/PlanUsageCard.vue.
 *
 * There is no subscription or metered quota in this edition, so the plan-usage card renders nothing
 * instead of an empty "Plan usage" section. Parent components still hold a template ref and read
 * `isFreeAccountError` / call `reload()`, so the stub exposes those two members as inert values.
 * The planUsage helper module is separately replaced by stubs/planUsage.ts.
 */

import { defineComponent } from 'vue';

export default defineComponent({
  name: 'PlanUsageCard',
  inheritAttrs: false,
  props: ['onFetchUsage', 'active'],
  setup(_props, { expose }) {
    expose({
      reload: async () => {},
      isFreeAccountError: false,
    });
    return () => null;
  },
});
