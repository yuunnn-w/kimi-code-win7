// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Windows 7 capability detection — pure logic, no Node built-ins, because the same decision has
 * to be reproducible in the renderer and in tests. The main process feeds it with host.ts.
 *
 * Contract, and it is the reason this module exists:
 *   * detection is total — every host answers with a full capability map;
 *   * a missing primitive always has a fallback selected here; the user is never asked to install
 *     anything (see plan.json `neverRequired`) and no wording changes;
 *   * this file never throws.
 *
 * `__KIMI_WIN7__` carries plan.json into both bundles (companion/build emits it), so main and
 * renderer decide from the same data.
 */

export interface WindowsVersion {
  major: number;
  minor: number;
  build: number;
}

export interface DegradationPlan {
  floor: { version: string; name: string };
  applyWhen: { maxWindowsVersion: string };
  commandLineSwitches: string[];
  features: Record<string, string>;
  neverRequired?: string[];
}

export interface HostCapabilities {
  platform: string;
  windows: boolean;
  windowsVersion: WindowsVersion | null;
  /** true when the built-in compat kit is expected to matter (Win7/8/8.1). */
  needsCompatKit: boolean;
  /** native primitive usable as-is? */
  features: {
    conpty: boolean;
    perMonitorDpiV2: boolean;
    directComposition: boolean;
    dwmCloak: boolean;
    gpuCompositing: boolean;
  };
  /** switches to hand to `app.commandLine` before any window is created. */
  commandLineSwitches: string[];
  /** feature → how it is served instead. Read by diagnostics, never shown to users. */
  degradation: Record<string, string>;
}

const CONPTY_MIN: WindowsVersion = { major: 10, minor: 0, build: 18362 };
const PER_MONITOR_V2_MIN: WindowsVersion = { major: 10, minor: 0, build: 17033 };
const COMPOSITION_MIN: WindowsVersion = { major: 8, minor: 0, build: 0 };

function atLeast(version: WindowsVersion, min: WindowsVersion): boolean {
  return rank(version) >= rank(min);
}

function rank(version: WindowsVersion): number {
  // build numbers stay below 1e6 in every released Windows; this keeps comparisons total.
  return version.major * 1e10 + version.minor * 1e6 + version.build;
}

export function parseWindowsVersion(release: string): WindowsVersion | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(release ?? '');
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), build: Number(m[3]) };
}

declare global {
  // Inlined by companion/build `define` (bare identifier only — globalThis.__KIMI_WIN7__ is NOT replaced).
  var __KIMI_WIN7__: DegradationPlan | undefined;
}

export function injectedPlan(): DegradationPlan | null {
  return typeof __KIMI_WIN7__ === 'object' && __KIMI_WIN7__ !== null ? __KIMI_WIN7__ : null;
}

const NO_DEGRADATION: HostCapabilities['degradation'] = {};

function passthrough(platform: string, version: WindowsVersion | null, features: HostCapabilities['features']): HostCapabilities {
  return { platform, windows: platform === 'win32', windowsVersion: version, needsCompatKit: false, features, commandLineSwitches: [], degradation: NO_DEGRADATION };
}

export function detectHost(options: { platform: string; release: string; plan?: DegradationPlan | null }): HostCapabilities {
  const plan = options.plan !== undefined ? options.plan : injectedPlan();
  const windows = options.platform === 'win32';
  const version = windows ? parseWindowsVersion(options.release) : null;

  const features = {
    conpty: version !== null && atLeast(version, CONPTY_MIN),
    perMonitorDpiV2: version !== null && atLeast(version, PER_MONITOR_V2_MIN),
    directComposition: version !== null && atLeast(version, COMPOSITION_MIN),
    dwmCloak: version !== null && atLeast(version, COMPOSITION_MIN),
    gpuCompositing: version !== null && atLeast(version, COMPOSITION_MIN),
  };

  if (version === null || plan == null) return passthrough(options.platform, version, features);

  // maxWindowsVersion is an inclusive ceiling ("apply when Windows <= maxWindowsVersion"):
  // with "6.1.7601" the plan applies to Win7 SP1 itself, and passes through on Win8+ (6.2+).
  const ceiling = parseWindowsVersion(plan.applyWhen?.maxWindowsVersion ?? '0.0.0');
  if (ceiling === null || rank(version) > rank(ceiling)) return passthrough(options.platform, version, features);

  return {
    platform: options.platform,
    windows,
    windowsVersion: version,
    needsCompatKit: true,
    features,
    commandLineSwitches: [...(plan.commandLineSwitches ?? [])],
    degradation: { ...(plan.features ?? {}) },
  };
}

/** Electron main process: `app.commandLine`, called before the first window exists. */
export function applyCommandLine(host: HostCapabilities, commandLine: { appendSwitch: (name: string, value?: string) => void }): void {
  for (const entry of host.commandLineSwitches) {
    const body = entry.replace(/^--/, '');
    const eq = body.indexOf('=');
    if (eq === -1) commandLine.appendSwitch(body);
    else commandLine.appendSwitch(body.slice(0, eq), body.slice(eq + 1));
  }
}
