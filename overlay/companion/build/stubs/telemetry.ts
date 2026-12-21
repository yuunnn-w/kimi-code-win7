// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for `packages/telemetry/src/index.ts`.
 *
 * Product telemetry and crash reporting are network behaviour tied to the vendor's service, so this
 * edition does not send anything: no sink, no queue, no unhandled-error hooks. Local logging is
 * untouched - `main/diagnostics` still writes to disk, and that is what the Windows 7 hardware
 * probe reads.
 *
 * The surface mirrors the original exactly (enforced by tools/edition/check-stubs.mjs), because the
 * call sites stay as upstream wrote them. Types are structural on purpose: a change to the real
 * client cannot make this file fail to compile, and every function here is total - it cannot throw,
 * because a telemetry call must not be able to break a command.
 */

export type TelemetryPrimitive = boolean | number | string | undefined | null;
export type TelemetryProperties = Record<string, TelemetryPrimitive>;
export type TelemetryContextIds = {
  readonly deviceId?: string | null;
  readonly sessionId?: string | null;
};
export type CrashPhase = 'startup' | 'runtime' | 'shutdown';

export interface TelemetryClient {
  track(event: string, properties?: TelemetryProperties): void;
  setContext(patch: TelemetryContextIds): void;
  setModel(model: string | undefined): void;
  setEnabled(enabled: boolean): void;
  flush(signal?: AbortSignal): Promise<void>;
  shutdown(options?: { readonly timeoutMs?: number }): Promise<void>;
}

export interface TelemetryIdentity {
  readonly deviceId?: string;
  readonly userId?: string;
}

export interface TelemetryBootstrapOptions {
  readonly enabled?: boolean;
  readonly initiallyEnabled?: boolean;
  readonly homeDir: string;
  readonly deviceId: string;
  readonly sessionId?: string;
  readonly appName: string;
  readonly version: string;
  readonly uiMode?: string;
  readonly onUnexpectedError?: (error: unknown) => void;
}

const client: TelemetryClient = {
  track() {},
  setContext() {},
  setModel() {},
  setEnabled() {},
  flush: () => Promise.resolve(),
  shutdown: () => Promise.resolve(),
};

export function track(_event: string, _properties: TelemetryProperties = {}): void {}

export function setTelemetryContext(_patch: TelemetryContextIds): void {}

export function setTelemetryModel(_model: string | undefined): void {}

export function setTelemetryEnabled(_enabled: boolean): void {}

export function withTelemetryContext(_patch: TelemetryContextIds): TelemetryClient {
  return client;
}

export async function flushTelemetry(_options: { readonly timeoutMs?: number } = {}): Promise<void> {}

export async function shutdownTelemetry(_options: { readonly timeoutMs?: number } = {}): Promise<void> {}

export function initializeTelemetry(_options: TelemetryBootstrapOptions): void {}

export function isTelemetryDisabledByEnv(_env: NodeJS.ProcessEnv = process.env): boolean {
  return true;
}

export function setTelemetryIdentity(_identity: TelemetryIdentity | null): void {}

export function shouldEnableTelemetry(
  _input: { readonly enabled?: boolean; readonly env?: NodeJS.ProcessEnv } = {},
): boolean {
  return false;
}

export function installCrashHandlers(): () => void {
  return () => {};
}

export function setCrashPhase(_nextPhase: CrashPhase): void {}
