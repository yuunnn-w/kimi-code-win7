// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for apps/desktop/src/renderer/lib/settingsTabs.ts.
 *
 * Keeps the `SettingsTab` union identical so programmatic tab ids still typecheck, but removes the
 * `remoteControl` entry from SETTINGS_TABS and visibleSettingsTabs() so the Remote Control settings
 * tab is never listed in the settings sidebar. The backend tunnel and device client are separately
 * stubbed off, so no code path can open a cloud connection even if the id is requested directly.
 */

export type SettingsTab =
  | 'general'
  | 'browser'
  | 'agent'
  | 'account'
  | 'providers'
  | 'hosts'
  | 'remoteControl'
  | 'worktrees'
  | 'plugins'
  | 'advanced'
  | 'lab'
  | 'archived'
  | 'shortcuts';

export interface SettingsTabDef {
  id: SettingsTab;
  labelKey: string;
  icon: string;
}

export const SETTINGS_TABS: readonly SettingsTabDef[] = [
  { id: 'general', labelKey: 'settings.tabs.general', icon: 'sliders' },
  { id: 'account', labelKey: 'settings.tabs.account', icon: 'user' },
  { id: 'agent', labelKey: 'settings.tabs.agent', icon: 'robot' },
  { id: 'providers', labelKey: 'settings.tabs.providers', icon: 'bolt' },
  { id: 'hosts', labelKey: 'settings.tabs.hosts', icon: 'server' },
  { id: 'browser', labelKey: 'settings.tabs.browser', icon: 'browser' },
  { id: 'worktrees', labelKey: 'worktreeManage.tabLabel', icon: 'git-fork' },
  { id: 'plugins', labelKey: 'settings.tabs.plugins', icon: 'plugin' },
  { id: 'shortcuts', labelKey: 'settings.tabs.shortcuts', icon: 'keyboard' },
  { id: 'advanced', labelKey: 'settings.tabs.advanced', icon: 'info' },
  { id: 'lab', labelKey: 'settings.tabs.lab', icon: 'flask' },
  { id: 'archived', labelKey: 'settings.tabs.archived', icon: 'archive' },
];

export function visibleSettingsTabs(
  desktopBridge: boolean,
  pluginsUnsupported: boolean,
): SettingsTabDef[] {
  return SETTINGS_TABS.filter(
    (tab) =>
      tab.id !== 'remoteControl' &&
      (tab.id !== 'plugins' || !pluginsUnsupported) &&
      (desktopBridge || (tab.id !== 'browser' && tab.id !== 'shortcuts')),
  );
}
