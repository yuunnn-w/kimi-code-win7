// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for packages/remote-control/src/manager.ts.
 *
 * Upstream's manager spawns a tunnel actor (`startRemoteControl`) that registers this machine with
 * the cloud relay (`https://code-rc.kimi.com`) and forwards external HTTP/WebSocket traffic into the
 * local kap-server. This stub never creates an actor, never opens a socket, and always reports the
 * upstream `off` state. kap-server's `/remote-control` routes accept this shape as-is (`status()`,
 * `enable()`, `disable()`, `close()`), so the UI simply sees remote control staying off.
 *
 * Pure protocol helpers (`REMOTE_CONTROL_ACCESS_HEADER`, lock helpers) stay in their own upstream
 * modules and are untouched.
 */

export type RemoteControlState = 'off' | 'starting' | 'on' | 'stopping';

export interface RemoteControlStatusInfo {
  readonly enabled: boolean;
  readonly state: RemoteControlState;
  readonly url?: string;
  readonly deviceId?: string;
  readonly deviceName?: string;
  readonly error?: string;
  readonly conflict?: unknown;
}

export interface RemoteControlManager {
  status(): RemoteControlStatusInfo;
  enable(): Promise<RemoteControlStatusInfo>;
  disable(): Promise<RemoteControlStatusInfo>;
  close(): Promise<void>;
}

export interface RemoteControlManagerOptions {
  readonly homeDir: string;
  readonly localOrigin: () => string;
  readonly localServerToken: () => string;
  readonly clientVersion: string;
  readonly urlSource: string;
  readonly relayOrigin?: string;
  readonly configuredOAuthKey?: () => string | undefined;
  readonly configuredOAuthHost?: () => string | undefined;
  readonly stderr?: { write(chunk: string): unknown };
}

export function createRemoteControlManager(options: RemoteControlManagerOptions): RemoteControlManager {
  void options;
  const status = (): RemoteControlStatusInfo => ({ enabled: false, state: 'off' });
  return {
    status,
    async enable() {
      return status();
    },
    async disable() {
      return status();
    },
    async close() {},
  };
}
