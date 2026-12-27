// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for `apps/desktop/src/main/release/updater.ts`.
 *
 * Upstream starts `electron-updater` in every packaged build except Preview. The feed it points at
 * is the commercial release channel (`resources/app-update.yml` -> `https://code.kimi.com/kimi-code/desktop/`),
 * and installing from it replaces this application with the official one. The community edition
 * publishes its own installer, so it never runs the updater at all.
 *
 * Replacing the whole updater module (instead of line-patching `lifecycle.ts` around
 * `initAutoUpdater`) keeps the guard working no matter how upstream refactors `lifecycle.ts` - the
 * old `00-edition/0004` patch broke as soon as upstream added an unrelated import beside
 * `initAutoUpdater` (be117e0) - and keeps `electron-updater` out of the main bundle entirely.
 * `20-build/0006` still sets `publish: null` so `resources/app-update.yml` is never generated.
 *
 * Public surface mirrors the original exactly (tools/edition/check-stubs.mjs enforces it): all
 * exports are inert and return upstream's own "update unsupported / idle / no auto download" shapes
 * without any network request.
 */

export type UpdateState = 'idle' | 'available' | 'downloading' | 'downloaded' | 'error';

export interface ReleaseNotes {
  zh?: string;
  en?: string;
}

export interface UpdateStatus {
  state: UpdateState;
  version?: string;
  percent?: number;
  message?: string;
  releaseDate?: string;
  releaseNotes?: ReleaseNotes;
}

export type UpdateCheckResult =
  | { outcome: 'available'; version?: string }
  | { outcome: 'latest' }
  | { outcome: 'unsupported' }
  | { outcome: 'error'; message: string };

export const UPDATE_CHECK_TIMED_OUT = 'update check timed out';
export const UPDATE_CHANNEL_UNAVAILABLE = 'update channel unavailable';

export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: string, listener: (...args: any[]) => void): void;
  off(event: string, listener: (...args: any[]) => void): void;
  setFeedURL?(options: unknown): void;
  allowPrerelease?: boolean;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface UpdateController {
  getStatus(): UpdateStatus;
  check(): Promise<UpdateCheckResult>;
  download(): void;
  install(): Promise<void>;
  setAutoDownload(enabled: boolean): void;
  stop(): void;
}

export interface RestartDecision {
  readonly proceed: boolean;
  readonly continueSessionIds: readonly string[];
}

export interface UpdateRestartDeps {
  confirmRestart: () => Promise<RestartDecision>;
  prepareSessionContinue: (sessionIds: readonly string[]) => void;
  beforeRestart?: () => Promise<void>;
}

export interface StartAutoUpdaterDeps extends UpdateRestartDeps {
  updater: UpdaterLike;
  send: (status: UpdateStatus) => void;
  isPackaged: boolean;
  initialDelayMs?: number;
  intervalMs?: number;
  intervalMsForChannel?: (channel: string) => number;
  autoDownload?: boolean;
  fetchNotes?: (version: string) => Promise<ReleaseNotes>;
  resolveFeedUrl?: () => Promise<string>;
  resolveDeviceId?: () => string;
  updateChannel?: string;
  resolveUpdateChannel?: () => Promise<string | null>;
}

export function updateChannelFromVersion(version: string): string {
  const tag = version.split('-')[1]?.split('.')[0];
  if (tag === 'canary' || tag === 'preview') return tag;
  return 'latest';
}

export function startAutoUpdater(_deps: StartAutoUpdaterDeps): UpdateController | null {
  return null;
}

export async function fetchReleaseNotes(_version: string): Promise<ReleaseNotes> {
  return {};
}

export function initAutoUpdater(_restart: UpdateRestartDeps): void {
  /* no updater in the community edition */
}

export function getUpdateStatus(): UpdateStatus {
  return { state: 'idle' };
}

export async function requestUpdateCheck(): Promise<UpdateCheckResult> {
  return { outcome: 'unsupported' };
}

export function requestUpdateDownload(): void {
  /* no updater in the community edition */
}

export async function requestUpdateInstall(): Promise<void> {
  /* no updater in the community edition */
}

export function getUpdateAutoDownload(): boolean {
  return false;
}

export function setUpdateAutoDownload(_enabled: boolean): void {
  /* no updater in the community edition */
}
