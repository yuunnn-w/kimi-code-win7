// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Main-process adapter: feeds detectHost() from the real host and keeps one answer per process.
 * Import this from Electron main only — it touches node:os.
 */
import { release } from 'node:os';
import { detectHost, type HostCapabilities } from './index';

let cached: HostCapabilities | null = null;

export function hostCapabilities(): HostCapabilities {
  cached ??= detectHost({ platform: process.platform, release: release() });
  return cached;
}

/** One-line record for the app log and the diagnostics bundle; never shown to users. */
export function win7Diagnostics(): Record<string, unknown> {
  const caps = hostCapabilities();
  return {
    platform: caps.platform,
    windowsVersion: caps.windowsVersion,
    needsCompatKit: caps.needsCompatKit,
    features: caps.features,
    switches: caps.commandLineSwitches,
    degradation: caps.degradation,
  };
}

export { applyCommandLine } from './index';
