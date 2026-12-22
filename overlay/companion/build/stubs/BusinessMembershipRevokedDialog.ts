// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for apps/desktop/src/renderer/components/BusinessMembershipRevokedDialog.vue.
 *
 * Account OAuth login itself is intentionally kept in this edition. What is removed is the
 * commercial membership-revocation popup that forces re-login when a workspace membership is
 * revoked by billing. Paired with patch 00-edition/0005 (which stops handleBusinessMembershipRevoked
 * from logging out and resetting auth when account.businessMembership is false), rendering nothing
 * keeps App.vue's <BusinessMembershipRevokedDialog> slot inert with no hidden logout side effect.
 */

import { defineComponent } from 'vue';

export default defineComponent({
  name: 'BusinessMembershipRevokedDialog',
  inheritAttrs: false,
  emits: ['relogin'],
  setup() {
    return () => null;
  },
});
