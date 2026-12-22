// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for apps/desktop/src/renderer/components/feedback/GlobalFeedbackDialog.vue.
 *
 * The global feedback dialog uploads user text, screenshots and session archives to the Kimi
 * service. This edition never opens that dialog. Submission endpoints are independently disabled
 * by the managedFeedback / managedFeedbackUpload stubs, so feedback cannot be uploaded from any
 * remaining surface either.
 */

import { defineComponent } from 'vue';

export default defineComponent({
  name: 'GlobalFeedbackDialog',
  inheritAttrs: false,
  emits: ['close'],
  setup() {
    return () => null;
  },
});
