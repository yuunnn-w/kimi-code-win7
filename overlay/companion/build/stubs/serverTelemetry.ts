// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for `packages/kap-server/src/services/telemetry.ts`.
 *
 * The embedded server wires its own cloud appender here — separate from the desktop main process,
 * with `appName: kimi-code-cli` and `uiMode: web` — and it needs an OAuth access token and an
 * account identity to do it. This edition does not upload product telemetry at all
 * (features `telemetry.product` / `telemetry.crash` are false), so:
 *
 *   - `initializeServerTelemetry()` returns `{}`, which is exactly what upstream returns when the
 *     user turned telemetry off, so `start.ts` and its shutdown path already handle it;
 *   - `isServerTelemetryDisabled()` answers for the edition rather than reading user config,
 *     because the second consumer of that predicate (`services/sessionRating.ts`, which posts
 *     per-session ratings) then stops posting too — a state with an account but no upload is not a
 *     state this edition can be in.
 *
 * `isEnvFlagEnabled` stays a faithful copy of upstream: other code may use it for unrelated flags,
 * and the predicate is exported as part of this module's surface (tools/edition/check-stubs.mjs
 * requires the surface to match). Nothing here imports application code, so an upstream refactor
 * cannot break this file.
 */

export interface ServerTelemetry {
  readonly appender?: unknown;
  readonly registration?: { dispose: () => void };
}

const TELEMETRY_DISABLE_ENV_VALUES = new Set(['1', 'true', 't', 'yes', 'y']);

export function isEnvFlagEnabled(value: string | undefined): boolean {
  return value !== undefined && TELEMETRY_DISABLE_ENV_VALUES.has(value.trim().toLowerCase());
}

export function isServerTelemetryDisabled(_core: unknown): boolean {
  return true;
}

export async function initializeServerTelemetry(
  _core: unknown,
  _homeDir: string,
): Promise<ServerTelemetry> {
  return {};
}

export async function shutdownServerTelemetry(_telemetry: ServerTelemetry): Promise<void> {
  /* nothing was started, so there is nothing to flush */
}
