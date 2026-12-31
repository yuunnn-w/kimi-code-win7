// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for apps/desktop/src/renderer/lib/settingsTabs.ts.
 *
 * Keeps the `SettingsTab` union identical so programmatic tab ids still typecheck, but removes the
 * `remoteControl` entry from every nav list so the Remote Control settings tab is never shown in
 * the settings sidebar. The backend tunnel and device client are separately stubbed off, so no code
 * path can open a cloud connection even if the id is requested directly.
 *
 * Cross-pin compatibility (one stub covers 1.8.x through 1.10.x):
 *   - <= 1.8.x: upstream exposes a flat SETTINGS_TABS list (with a `plugins` tab) and
 *     SettingsDialog calls visibleSettingsTabs(desktopBridge, pluginsUnsupported) with two arguments.
 *   - 1.9.0: upstream dropped the plugins tab and calls visibleSettingsTabs(desktopBridge) with one
 *     argument; the grouped nav (SETTINGS_NAV_GROUPS / visibleSettingsNavGroups) arrived in late
 *     1.9.0 canaries.
 *   - 1.9.0+ grouped nav: SettingsDialog renders visibleSettingsNavGroups(desktopBridge[, browserDisabled])
 *     and never calls visibleSettingsTabs at runtime.
 * The one-argument call therefore returns the grouped-nav tabs (no legacy plugins tab), while the
 * legacy two-argument call keeps the old pluginsUnsupported filtering.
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

export interface SettingsNavTab extends SettingsTabDef {
  kind: 'tab';
  desktopOnly?: boolean;
}

export interface SettingsNavLink {
  kind: 'link';
  id: 'extensions';
  labelKey: string;
  icon: string;
  externalIcon: string;
}

export type SettingsNavItem = SettingsNavTab | SettingsNavLink;

export type SettingsNavGroupId = 'basics' | 'connections' | 'about';

export interface SettingsNavGroup {
  id: SettingsNavGroupId;
  items: readonly SettingsNavItem[];
}

export const SETTINGS_NAV_GROUPS: readonly SettingsNavGroup[] = [
  {
    id: 'basics',
    items: [
      { kind: 'tab', id: 'general', labelKey: 'settings.tabs.general', icon: 'sliders-filled' },
      { kind: 'tab', id: 'account', labelKey: 'settings.tabs.account', icon: 'user-filled' },
      { kind: 'tab', id: 'agent', labelKey: 'settings.tabs.agent', icon: 'chat-bubble' },
      { kind: 'tab', id: 'providers', labelKey: 'settings.tabs.providers', icon: 'box' },
    ],
  },
  {
    id: 'connections',
    items: [
      { kind: 'tab', id: 'hosts', labelKey: 'settings.tabs.hosts', icon: 'monitor' },
      { kind: 'tab', id: 'browser', labelKey: 'settings.tabs.browser', icon: 'browser', desktopOnly: true },
      { kind: 'tab', id: 'worktrees', labelKey: 'worktreeManage.tabLabel', icon: 'git-branch' },
      {
        kind: 'link',
        id: 'extensions',
        labelKey: 'settings.tabs.extensions',
        icon: 'grid-filled',
        externalIcon: 'external-link-filled',
      },
      { kind: 'tab', id: 'shortcuts', labelKey: 'settings.tabs.shortcuts', icon: 'hotkey', desktopOnly: true },
    ],
  },
  {
    id: 'about',
    items: [
      { kind: 'tab', id: 'advanced', labelKey: 'settings.tabs.advanced', icon: 'info' },
      { kind: 'tab', id: 'lab', labelKey: 'settings.tabs.lab', icon: 'wand' },
      { kind: 'tab', id: 'archived', labelKey: 'settings.tabs.archived', icon: 'archive' },
    ],
  },
];

function isSettingsNavTab(item: SettingsNavItem): item is SettingsNavTab {
  return item.kind === 'tab';
}

function toSettingsTabDef({ id, labelKey, icon }: SettingsNavTab): SettingsTabDef {
  return { id, labelKey, icon };
}

export function visibleSettingsNavGroups(desktopBridge: boolean, browserDisabled = false): SettingsNavGroup[] {
  return SETTINGS_NAV_GROUPS.map((group) => ({
    id: group.id,
    items: group.items.filter(
      (item) =>
        item.id !== 'remoteControl' &&
        (item.kind === 'link' || desktopBridge || item.desktopOnly !== true) &&
        (item.id !== 'browser' || !browserDisabled),
    ),
  })).filter((group) => group.items.length > 0);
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

export function visibleSettingsTabs(desktopBridge: boolean, ...rest: boolean[]): SettingsTabDef[] {
  if (rest.length === 0) {
    return visibleSettingsNavGroups(desktopBridge).flatMap((group) =>
      group.items.filter(isSettingsNavTab).map(toSettingsTabDef),
    );
  }
  const pluginsUnsupported = rest[0] === true;
  return SETTINGS_TABS.filter(
    (tab) =>
      tab.id !== 'remoteControl' &&
      (tab.id !== 'plugins' || !pluginsUnsupported) &&
      (desktopBridge || (tab.id !== 'browser' && tab.id !== 'shortcuts')),
  );
}
