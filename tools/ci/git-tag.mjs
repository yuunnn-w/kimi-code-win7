// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Pure tag parsing / comparison / gate decision for git-for-windows tags like v2.56.1.windows.2.

export function parseGitTag(tag) {
  const m = /^v(\d+)\.(\d+)\.(\d+)\.windows\.(\d+)$/.exec(String(tag ?? '').trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}

export function compareGitTags(a, b) {
  const ka = parseGitTag(a);
  const kb = parseGitTag(b);
  if (!ka || !kb) return String(a).localeCompare(String(b));
  for (let i = 0; i < 4; i += 1) if (ka[i] !== kb[i]) return ka[i] - kb[i];
  return 0;
}

export function decideGit({ newest, pin, headSha, previous }) {
  if (!parseGitTag(newest) || !parseGitTag(pin)) {
    return { run: false, reason: 'unrecognized-tag-format', detail: { pin, newest } };
  }
  const ahead = compareGitTags(newest, pin) > 0;
  if (!ahead) return { run: false, reason: 'no-new-git-release', detail: { pin, newest } };
  if (previous && previous.conclusion !== 'success' && previous.headSha === headSha) {
    return {
      run: false,
      reason: 'previous-run-failed-and-repo-unchanged',
      detail: { previousConclusion: previous.conclusion, previousRunHead: previous.headSha, headSha },
    };
  }
  return { run: true, reason: 'new-git-release-available', detail: { pin, newest } };
}
