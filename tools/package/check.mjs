// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make package-check` — assert what the shipped application contains, by reading the packed
// artifact instead of the directory the build happened to leave behind.
//
// Why this gate exists: the upstream packaging script is `dist:prebuilt-renderer` — it packs whatever
// renderer output already exists. On a freshly re-rolled tree there is none, so packaging succeeded,
// every PE gate passed, the app process started and wrote its logs — and the installer shipped an
// application with no window. "It launches" is not "it has a UI"; only the artifact can tell.
//
// The assertions live in config/package-assertions.json (data, per AGENTS.md), so adding a claim —
// another architecture, a new resource — edits the inventory, not this file.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fail, log, readJson, resolveRepo } from '../lib/fsx.mjs';
import { CONFIG } from '../lib/paths.mjs';
import { findAsar, readAsarFile, readAsarIndex } from '../lib/asar.mjs';
import { PeFile } from '../lib/pe.mjs';
import { retargetProcessPrng } from '../win7/procprng.mjs';

const MAX_SCAN_BYTES = 32 * 1024 * 1024;

export async function run(argv) {
  const spec = await readJson(CONFIG.packageAssertions);
  const dir = argv['--dir'] ?? argv._?.[0] ?? resolveRepo('work', 'apps', 'desktop', 'dist-app', 'win-unpacked');
  if (!existsSync(dir)) fail(`nothing packaged under ${dir} — run \`make build dist\` first`);

  const problems = [];
  let checked = 0;
  let index = null;
  const archive = path.join(dir, spec.asar);
  if (spec.asar && existsSync(archive)) {
    index = readAsarIndex(archive);
    log(`archive index: ${spec.asar} — ${index.files.size} entries, ${[...index.files.values()].reduce((n, e) => n + (e.size || 0), 0)} packed bytes`);
    spotCheckIntegrity(archive, index, problems);
  } else if (spec.asar) {
    problems.push(`missing archive: ${spec.asar}`);
  }

  for (const entry of spec.mustExist ?? []) {
    checked += 1;
    const full = path.join(dir, entry.path);
    if (!existsSync(full)) {
      problems.push(`${entry.path} is not in the package (${entry.why})`);
      continue;
    }
    const size = statSync(full).isDirectory() ? -1 : statSync(full).size;
    if (size >= 0 && entry.minBytes && size < entry.minBytes) {
      problems.push(`${entry.path} is ${size} bytes, expected at least ${entry.minBytes} (${entry.why})`);
    } else {
      log(`  present: ${entry.path}${size >= 0 ? ` (${size} bytes)` : ' (directory)'}`);
    }
  }

  for (const entry of spec.mustNotExist ?? []) {
    checked += 1;
    if (existsSync(path.join(dir, entry.path))) problems.push(`${entry.path} must not be in the package (${entry.why})`);
    else log(`  absent: ${entry.path}`);
  }

  for (const entry of spec.mustTargetKitProcessPrng ?? []) {
    checked += 2;
    const target = path.join(dir, entry.path);
    const modName = entry.module ?? 'win7fixups.dll';
    const kitPath = path.join(path.dirname(target), modName);
    if (!existsSync(target) || !existsSync(kitPath)) {
      problems.push(`${entry.path} or ${modName} missing for ProcessPrng routing check (${entry.why})`);
      continue;
    }
    const kit = new PeFile(readFileSync(kitPath));
    if (!kit.exports().includes('ProcessPrng')) {
      problems.push(`${modName} next to ${entry.path} does not export ProcessPrng (${entry.why})`);
    } else {
      log(`  kit exports ProcessPrng: ${modName}`);
    }
    const probe = retargetProcessPrng(Buffer.from(readFileSync(target)), { moduleName: modName });
    if (!probe.ok || probe.sites < 1 || probe.changed !== 0) {
      problems.push(`${entry.path} does not route checked ProcessPrng lookups to ${modName} (${probe.ok ? `sites=${probe.sites}, wouldRewrite=${probe.changed}` : probe.reason}) — ${entry.why}`);
    } else {
      log(`  ${entry.path}: ${probe.sites} checked ProcessPrng lookup site(s) already target ${modName}`);
    }
  }

  for (const entry of spec.mustBeInArchive ?? []) {
    checked += 1;
    if (!index) continue;
    const hits = findAsar(index, entry.path);
    if (!hits.length) {
      problems.push(`${entry.path} is not inside ${spec.asar} (${entry.why})`);
      continue;
    }
    const tooSmall = hits.filter((h) => entry.minBytes && index.files.get(h).size < entry.minBytes);
    if (tooSmall.length) problems.push(`${entry.path} is present but too small: ${tooSmall.map((h) => `${h}=${index.files.get(h).size}`).join(', ')}`);
    else log(`  in archive: ${hits.join(', ')} (${hits.reduce((n, h) => n + index.files.get(h).size, 0)} bytes)`);
  }

  for (const entry of spec.mustNotBeInArchive ?? []) {
    checked += 1;
    if (!index) continue;
    const hits = findAsar(index, entry.path);
    if (hits.length) problems.push(`${entry.path} must not be shipped: ${hits.join(', ')} (${entry.why})`);
    else log(`  not in archive: ${entry.path}`);
  }

  for (const group of spec.noStringsIn ?? []) {
    const [kind, needle] = splitWhere(group.where);
    const sources = kind === 'archive' ? archiveSources(archive, index, needle, group.extensions) : dirSources(dir, needle, group.extensions);
    if (!sources.length) {
      problems.push(`${group.where}: nothing to scan (${group.why})`);
      continue;
    }
    let hits = 0;
    for (const source of sources) {
      for (const needleText of group.strings) {
        if (source.text.includes(needleText)) {
          hits += 1;
          problems.push(`${source.name} still contains "${needleText}" (${group.why})`);
        }
      }
      checked += 1;
    }
    log(`  scanned ${sources.length} file(s) under ${group.where} for ${group.strings.length} forbidden string(s): ${hits ? `${hits} hit(s)` : 'clean'}`);
  }

  log(`package-check: ${checked} assertion(s) over ${dir.replace(/\\/g, '/')}`);
  if (problems.length) {
    for (const problem of problems) log(`FAIL ${problem}`);
    fail(`the packaged application does not match config/package-assertions.json (${problems.length} problem(s))`);
  }
  log('package-check: the shipped artifact is what we say it is');
  return { ok: true, problems };
}

function splitWhere(where) {
  const at = where.indexOf(':');
  return at < 0 ? ['dir', where] : [where.slice(0, at), where.slice(at + 1)];
}

/** Entries under an archive prefix, as {name, text}. */
function archiveSources(archive, index, prefix, extensions = []) {
  if (!index) return [];
  const hits = findAsar(index, prefix.endsWith('/') ? prefix : `${prefix}/`);
  return hits
    .filter((p) => !extensions.length || extensions.some((e) => p.toLowerCase().endsWith(e)))
    .map((name) => ({ name, text: safeText(readAsarFile(archive, index, name, MAX_SCAN_BYTES)) }));
}

function dirSources(root, rel, extensions = []) {
  const base = path.join(root, rel);
  if (!existsSync(base)) return [];
  const out = [];
  const stack = [base];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (!extensions.length || extensions.some((e) => entry.name.endsWith(e))) {
        if (statSync(full).size <= MAX_SCAN_BYTES) out.push({ name: path.relative(root, full).replace(/\\/g, '/'), text: safeText(readFileSync(full)) });
      }
    }
  }
  return out;
}

function safeText(buf) {
  return buf.toString('latin1');
}

/**
 * The index records a SHA256 per entry; verifying a few of them proves blocksOffset is right, which
 * is the difference between "the file is listed" and "the bytes we would ship are those bytes".
 */
function spotCheckIntegrity(archive, index, problems) {
  let verified = 0;
  for (const name of index.files.keys()) {
    const entry = index.files.get(name);
    if (!entry.sha256 || !entry.size || entry.size > 2 * 1024 * 1024 || entry.offset === null) continue;
    const hash = crypto.createHash('sha256').update(readAsarFile(archive, index, name, entry.size)).digest('hex');
    if (hash !== entry.sha256) problems.push(`${name}: bytes in the archive do not match the index hash`);
    if (++verified >= 5) break;
  }
  log(`  index hashes verified for ${verified} entry(ies)`);
}
