// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Optional community-edition replacement for useQuotaResetCards.ts (only aliased when upstream
 * has this module — rule has optional: true in aliases.json, so older pins without it skip cleanly).
 *
 * Quota reset cards are a commercial subscription/quota surface: they fetch paid quota-reset card
 * lists and consume cards through the account API. This stub never calls any API method, never
 * fetches and always exposes an empty, non-interactive controller. Paired with planUsage's inert
 * quota-reset helper exports and the null-render QuotaResetCardsSection/History stubs, no quota
 * reset request or dialog can occur on newer upstream versions either.
 */
import { ref, type Ref } from 'vue';

export interface QuotaResetCardsApi {
  listQuotaResetCards?: unknown;
  getQuotaResetCardEligibility?: unknown;
  useQuotaResetCard?: unknown;
}

export interface UseQuotaResetCardsOptions {
  api: QuotaResetCardsApi;
  signedIn: unknown;
  active: unknown;
  locale: unknown;
  accountKey?: unknown;
  t: (key: string, params?: Record<string, unknown>) => string;
  onQuotaChanged?: () => void | Promise<void>;
}

export interface QuotaResetCardsController {
  loading: Readonly<Ref<boolean>>;
  loaded: Readonly<Ref<boolean>>;
  loadError: Readonly<Ref<string | null>>;
  availableCards: Readonly<Ref<readonly unknown[]>>;
  historyCards: Readonly<Ref<readonly unknown[]>>;
  nextPageToken: Readonly<Ref<string | undefined>>;
  loadingMoreHistory: Readonly<Ref<boolean>>;
  eligibilityUnsupported: Readonly<Ref<boolean>>;
  checkingCardId: Readonly<Ref<string | null>>;
  confirmCard: Readonly<Ref<unknown>>;
  submittingUse: Readonly<Ref<boolean>>;
  noQuotaCard: Readonly<Ref<unknown>>;
  reload: () => Promise<void>;
  loadMoreHistory: () => Promise<void>;
  requestUseCard: (card: unknown) => Promise<void>;
  confirmUseCard: () => Promise<void>;
  dismissConfirm: () => void;
  dismissNoQuota: () => void;
}

export function useQuotaResetCards(_options: UseQuotaResetCardsOptions): QuotaResetCardsController {
  const loading = ref(false);
  const loaded = ref(true);
  const loadError = ref<string | null>(null);
  const availableCards = ref<readonly unknown[]>([]);
  const historyCards = ref<readonly unknown[]>([]);
  const nextPageToken = ref<string | undefined>(undefined);
  const loadingMoreHistory = ref(false);
  const eligibilityUnsupported = ref(false);
  const checkingCardId = ref<string | null>(null);
  const confirmCard = ref<unknown>(null);
  const submittingUse = ref(false);
  const noQuotaCard = ref<unknown>(null);

  return {
    loading,
    loaded,
    loadError,
    availableCards,
    historyCards,
    nextPageToken,
    loadingMoreHistory,
    eligibilityUnsupported,
    checkingCardId,
    confirmCard,
    submittingUse,
    noQuotaCard,
    async reload() {},
    async loadMoreHistory() {},
    async requestUseCard(_card: unknown) {},
    async confirmUseCard() {
      confirmCard.value = null;
    },
    dismissConfirm() {
      confirmCard.value = null;
    },
    dismissNoQuota() {
      noQuotaCard.value = null;
    },
  };
}
