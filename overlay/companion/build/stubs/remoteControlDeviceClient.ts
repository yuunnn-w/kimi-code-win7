// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for packages/remote-control/src/device-client.ts.
 *
 * Upstream's RemoteControlDeviceClient exchanges OAuth credentials with the cloud relay and lists
 * or mutates devices registered to the account (`/v1/remote/devices`). In the community edition no
 * relay device API is contacted: listDevices() returns an empty local list and mutations reject
 * with RemoteControlDeviceClientError, which kap-server's handleDeviceRoute already turns into a
 * clean errEnvelope response.
 */

export interface RemoteControlDevice {
  readonly device_id: string;
  readonly alias: string;
  readonly status: 'online' | 'offline';
  readonly platform: string;
  readonly client_version: string;
  readonly local_base_url: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_remote_access_at: string;
}

export interface RemoteControlDeviceList {
  readonly devices: RemoteControlDevice[];
  readonly max_devices?: number;
}

export class RemoteControlDeviceClientError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'RemoteControlDeviceClientError';
  }
}

export interface RemoteControlDeviceClientOptions {
  readonly homeDir: string;
  readonly configuredOAuthKey?: () => string | undefined;
  readonly configuredOAuthHost?: () => string | undefined;
  readonly relayOrigin?: string;
  readonly fetchImpl?: typeof fetch;
}

const DISABLED_MESSAGE = 'Remote Control is disabled in this edition.';

export class RemoteControlDeviceClient {
  constructor(private readonly options: RemoteControlDeviceClientOptions) {
    void this.options;
  }

  clear(): void {}

  async listDevices(): Promise<RemoteControlDeviceList> {
    return { devices: [] };
  }

  async renameDevice(_deviceId: string, _alias: string): Promise<void> {
    throw new RemoteControlDeviceClientError(DISABLED_MESSAGE);
  }

  async deactivateDevice(_deviceId: string): Promise<void> {
    throw new RemoteControlDeviceClientError(DISABLED_MESSAGE);
  }

  async deleteDevice(_deviceId: string): Promise<void> {
    throw new RemoteControlDeviceClientError(DISABLED_MESSAGE);
  }
}
