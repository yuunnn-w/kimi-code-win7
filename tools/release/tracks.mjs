// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Upstream track classification and per-track GitHub Release tag helpers. Pure functions here
// are shared by CI gate scripts, release upload/prepare/prune tools and unit tests.
// Tracks: upstream tags are `kimi-code-desktop@X.Y.Z` (stable) and `kimi-code-desktop@X.Y.Z-canary.<ts>-<sha>`
// (canary / pre-release). Keeping "one latest per track" cannot be done by sorting versions or
// timestamps together because canary base versions/timestamps interleave with official releases.
import { readFileSync } from 'node:fs';
import { readJson, resolveRepo } from '../lib/fsx.mjs';

let cachedCfg = null;
export function readTracksConfig() {
  if (cachedCfg) return cachedCfg;
  cachedCfg = JSON.parse(readFileSync(resolveRepo('config', 'upstream-tracks.json'), 'utf8'));
  return cachedCfg;
}

export function upstreamVersionFromTag(tagOrVersion) {
  return String(tagOrVersion ?? '').replace(/^kimi-code(-desktop)?@/, '').trim();
}

export function trackOfUpstreamTag(tagOrVersion, cfg = readTracksConfig()) {
  const version = upstreamVersionFromTag(tagOrVersion);
  for (const t of cfg.tracks) {
    if (t.kind === 'prerelease' && t.prereleaseMarker && version.includes(t.prereleaseMarker)) return t.id;
  }
  for (const t of cfg.tracks) {
    if (t.kind === 'stable' && /^\d+\.\d+\.\d+$/.test(version)) return t.id;
  }
  return null;
}

export function compareUpstreamTagsInTrack(a, b) {
  const va = upstreamVersionFromTag(a);
  const vb = upstreamVersionFromTag(b);
  const na = /^(\d+)\.(\d+)\.(\d+)/.exec(va)?.slice(1).map(Number) ?? [0, 0, 0];
  const nb = /^(\d+)\.(\d+)\.(\d+)/.exec(vb)?.slice(1).map(Number) ?? [0, 0, 0];
  for (let i = 0; i < 3; i += 1) if (na[i] !== nb[i]) return na[i] - nb[i];
  const ta = Number(/-canary\.(\d{14})/.exec(va)?.[1] ?? 0);
  const tb = Number(/-canary\.(\d{14})/.exec(vb)?.[1] ?? 0);
  if (ta !== tb) return ta - tb;
  return String(a).localeCompare(String(b));
}

export function selectNewestUpstreamTagForTrack(tags, trackId, cfg = readTracksConfig()) {
  const list = (tags ?? []).filter((t) => trackOfUpstreamTag(t, cfg) === trackId).sort(compareUpstreamTagsInTrack);
  return list.length ? list[list.length - 1] : null;
}

export function trackReleaseTagForUpstream(tagOrVersion, cfg = readTracksConfig()) {
  return `${cfg.releaseTagPrefix}${upstreamVersionFromTag(tagOrVersion)}`;
}

export function trackOfReleaseTag(releaseTag, cfg = readTracksConfig()) {
  if (typeof releaseTag !== 'string' || !releaseTag.startsWith(cfg.releaseTagPrefix)) return null;
  return trackOfUpstreamTag(releaseTag.slice(cfg.releaseTagPrefix.length), cfg);
}

export function releaseTitleForTrack(cmVersion, upstreamTagOrVersion, trackId, cfg = readTracksConfig()) {
  const label = cfg.tracks.find((t) => t.id === trackId)?.label ?? trackId;
  return `v${cmVersion} (Kimi Code Desktop ${upstreamVersionFromTag(upstreamTagOrVersion)}) [${label}]`;
}

export function prereleaseFlagForTrack(trackId, cfg = readTracksConfig()) {
  return Boolean(cfg.tracks.find((t) => t.id === trackId)?.prereleaseFlag);
}

export async function run(argv) {
  // CLI entry (`release track-tag`): prints ONLY the tag string to stdout so `$(...)` capture is clean.
  const pin = argv['--pin'] || (await readJson(resolveRepo('upstream.json'))).tracking.pin;
  const tag = trackReleaseTagForUpstream(pin);
  process.stdout.write(tag + '\n');
  return { ok: true, tag };
}
