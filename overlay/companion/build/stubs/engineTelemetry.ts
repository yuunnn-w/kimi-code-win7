// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for `apps/desktop/src/engine/telemetry.ts` (present on upstream
 * pins >= 1b73a93 where desktop telemetry moved into the engine host, e.g. utility-process engine
 * mode and engine restarts).
 *
 * `main/diagnostics/telemetry.ts` alone is no longer enough on these pins: `engine-host.ts` imports
 * `wireEngineTelemetry` and `countSessions` directly and exposes them to the engine supervisor and
 * utility host bridge. Replacing this leaf too keeps `createCloudAppender` out of the main bundle
 * entirely (so neither `startPeriodicFlush` nor cloud appender strings survive in `out/*.cjs`) and
 * guarantees both inline and utility engine telemetry return upstream's own "telemetry off" shape.
 *
 * Types and pure helper mirror upstream; `wireEngineTelemetry` returns null without opening any
 * appender or registering `onTrackReady`, and `countSessions` resolves to 0 locally (no IO).
 */

export type EngineTrack = (event: string, properties?: unknown) => void;

export interface EngineTelemetryOptions {
  readonly deviceId: string;
  readonly firstLaunch: boolean;
  readonly onTrackReady: (track: EngineTrack) => void;
}

export interface EngineTelemetry {
  readonly shutdown: () => Promise<void>;
}

const TRUE_ENV_VALUES = new Set(['1', 'true', 't', 'yes', 'y']);

export function isTelemetryConsentEnabled(
  configValue: unknown,
  envValue: string | undefined,
): boolean {
  if (envValue !== undefined && TRUE_ENV_VALUES.has(envValue.trim().toLowerCase())) {
    return false;
  }
  return configValue !== false;
}

export async function countSessions(_core?: unknown): Promise<number> {
  return 0;
}

export async function wireEngineTelemetry(
  _core: unknown,
  _log: unknown,
  _options?: EngineTelemetryOptions,
): Promise<EngineTelemetry | null> {
  return null;
}
