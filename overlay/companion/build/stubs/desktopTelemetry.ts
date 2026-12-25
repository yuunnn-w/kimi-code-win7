// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for `apps/desktop/src/main/diagnostics/telemetry.ts`.
 *
 * What that module does upstream is open a cloud appender on the embedded core: it needs an access
 * token from the Kimi account (`IOAuthToolkit`) and an identity from `IOAuthService`, and it ships
 * every `trackDesktopEvent()` call plus a periodic system-metrics sample to the service. In this
 * edition there is no Kimi account (features `telemetry.product` / `telemetry.crash` are false),
 * so `wireDesktopTelemetry()` wires nothing and returns null — which is also upstream's own shape
 * for a user who turned telemetry off in config, so every caller already handles it.
 *
 * Not affected by this file: the local diagnostics that look similar but stay on disk —
 * `log.ts`, `incidents.ts`, `collector.ts` (it calls `system-metrics` helpers directly), and
 * `crash-reporter.ts`, which upstream starts with `uploadToServer: false`.
 * `track.ts` keeps working: with no impl installed its events stay in the bounded in-memory
 * buffer and are never sent anywhere.
 *
 * The pure helpers are re-implemented rather than dropped so the module surface matches the
 * original exactly (enforced by tools/edition/check-stubs.mjs) and a future caller gets the same
 * arithmetic. They import nothing, which is what keeps this file alive when upstream moves.
 */

export interface DesktopTelemetryHandle {
  readonly shutdown: () => Promise<void>;
}

export interface DesktopTelemetryIdentity {
  readonly deviceId: string;
  readonly engineProcess?: unknown;
  readonly engineEventLoopDelay?: unknown;
}

export interface DesktopTelemetryEngine {
  wireTelemetry(options: unknown): Promise<unknown>;
  sessionCount(): Promise<number>;
}

const TRUE_ENV_VALUES = new Set(['1', 'true', 't', 'yes', 'y']);
const DAY_MS = 86_400_000;

export function daysSince(birthtimeMs: number, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - birthtimeMs) / DAY_MS));
}

export function resetDaysSinceInstallCacheForTests(): void {
  /* no cache in this edition */
}

export function isTelemetryConsentEnabled(
  configValue: unknown,
  envValue: string | undefined,
): boolean {
  if (envValue !== undefined && TRUE_ENV_VALUES.has(envValue.trim().toLowerCase())) {
    return false;
  }
  return configValue !== false;
}

export async function wireDesktopTelemetry(
  _core: unknown,
  _identity: DesktopTelemetryIdentity,
): Promise<DesktopTelemetryHandle | null> {
  return null;
}
