// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for `planUsage.ts` (both upstream locations:
 * `packages/app-core/src/lib/planUsage.ts` on pre-1.9.0 pins and
 * `apps/desktop/src/renderer/core/lib/planUsage.ts` on 1.9.0+ renderer-inlined pins).
 *
 * There is no subscription in this edition, so every plan/quota primitive reports "nothing to
 * show" instead of inventing numbers: the settings card renders empty and hides itself, and
 * `shouldShowUpgrade` is false, which is what removes the upsell affordances.
 *
 * Surface mirrors the original exactly (enforced by tools/edition/check-stubs.mjs). Types are
 * structural on purpose — the real `ManagedQuota` stays assignable to these, but a change to it
 * cannot break this file.
 */

export type UsageTranslator = (key: string, params?: Record<string, unknown>) => string;

export type QuotaUsageKey = 'limit5h' | 'limit7d' | 'monthTotal';

export interface QuotaEntryLike {
  usedRatio?: number;
  resetAt?: string;
}

export interface QuotaLike {
  usages?: Partial<Record<QuotaUsageKey | 'monthCode', QuotaEntryLike>>;
}

export interface QuotaUsageRow {
  key: QuotaUsageKey;
  entry: QuotaEntryLike;
}

export interface MonthlyBreakdown {
  totalRatio: number;
  codeRatio: number;
  kimiRatio: number;
}

export function quotaUsageRows(_quota: QuotaLike): QuotaUsageRow[] {
  return [];
}

export function monthlyBreakdown(_quota: QuotaLike): MonthlyBreakdown | null {
  return null;
}

export function formatQuotaLabel(key: QuotaUsageKey, _t: UsageTranslator): string {
  return key;
}

export function formatResetAt(_resetAt: string, _t: UsageTranslator, _locale: string = 'en'): string {
  return '';
}

export function usageSeverity(_ratio: number): 'ok' | 'warn' | 'danger' {
  return 'ok';
}

export function usagePercent(_ratio: number): number {
  return 0;
}

/** No tier ladder: everyone is at the top of it, so nothing is ever labelled "upgrade to keep going". */
export const MAX_USER_LEVEL = 0;
export const FREE_USER_LEVEL = 0;
export const FREE_USER_LEVEL_V2 = 0;

export function shouldShowUpgrade(_userLevel: number | undefined): boolean {
  return false;
}

export function isFreePlan(_userLevel: number, _goodsVersion?: number): boolean {
  return true;
}

export function isCodeMembershipPlan(_userLevel: number, _goodsVersion?: number): boolean {
  return false;
}

export function moneyParts(cents: number, currency: string): { symbol: string; number: string } {
  const formatted = (cents / 100).toFixed(2);
  switch (currency.toUpperCase()) {
    case 'CNY':
      return { symbol: '¥', number: formatted };
    case 'USD':
      return { symbol: '$', number: formatted };
    default:
      return { symbol: '', number: `${formatted} ${currency}` };
  }
}

// Quota-reset card helpers introduced by newer upstream pins (present in 1.8.0 and later canary,
// absent in f36086c — check-stubs allows extra stub exports). Kept inert so the commercial quota
// reset surface never produces numbers, reset-card titles, business-error branches or API locales.
export function extractQuotaResetPercent(_cardName: string): string | null {
  return null;
}

export function formatQuotaResetCardRowTitle(_cardName: string, _t: UsageTranslator): string {
  return '';
}

export function formatQuotaResetTimestamp(_iso: string): string {
  return '';
}

export function quotaResetApiLanguage(_locale: string): string {
  return 'en-US';
}

export function isQuotaResetBusinessErrorCode(_code: string | undefined): boolean {
  return false;
}
