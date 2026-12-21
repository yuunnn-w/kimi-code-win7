// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make win7-shimimports` — satisfy imports of functions a Windows version does not export, by
// re-attributing the import that asks for them to a module that does.
//
// `win7-relink` handles the easy case: the replacement exists in the same system DLL, so the imported
// name can be substituted in place. The harder case is a name that exists nowhere on that OS: the
// loader looks it up inside the module the descriptor names, and no DLL placed next to the exe can
// change that. The fix is to change which module the descriptor names.
//
// Why a whole descriptor and not one slot: the image's code calls through the ImportAddressTable,
// where `__imp_X` is a fixed address. Rebuilding an ImportAddressTable or ImportLookupTable somewhere
// else moves those addresses, and splitting an array shifts them. Measured on the bundled shell
// runtime (msys-2.0.dll): copying its import directory verbatim to a location we made room for - same
// bytes, only the data directory changed - is enough for the image to stop loading (STATUS_DLL_NOT_FOUND
// on the build host), and appending a section to it is enough for a Cygwin-derived runtime to refuse to
// load at all. Pointing an untouched descriptor at a different module is not: the arrays, their
// addresses and every slot's position stay exactly as the image was linked, and the runtime starts.
//
// So the descriptor's Name field is repointed at one string for our own module, placed in dead space
// inside the section that already holds the import tables, and the module then has to answer for
// **every** name in that descriptor: the ones the OS lacks come from our kit's implementations, the
// rest are forwarder exports to the module they came from. That list is not written by hand - this
// tool writes it to reports/win7-shimimports.json and `make kit` builds the exports from it, so a
// future upstream binary adds forwarders by being scanned, not by being remembered.
//
// Refusals, all of them reasons rather than guesses:
//   - a descriptor imported by ordinal: the ordinal space belongs to the original module;
//   - no dead range inside the import section's file data that no data directory, import structure
//     or base relocation points into;
//   - one name wanted from two different modules by the set of images we ship: a forwarder export has
//     one target, so the build stops and says which two.
//
// Every rewrite is re-parsed: each retargeted descriptor must read back with the same names in the
// same slots under the new module, or the build fails.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fail, log, resolveRepo } from '../lib/fsx.mjs';
import { PeFile } from '../lib/pe.mjs';
import { loadWin7Table } from '../lib/win7table.mjs';
import { relinkHandles } from './relink.mjs';

const ALIGN = 16;
const alignUp = (value, a) => (value + a - 1) & ~(a - 1);
const DATADIRS = 16;

function headerOffsets(buf) {
  const sig = buf.readUInt32LE(0x3c);
  const fileHeader = sig + 4;
  const optional = fileHeader + 20;
  const magic = buf.readUInt16LE(optional);
  const six4 = magic === 0x20b;
  return {
    sig,
    fileHeader,
    optional,
    six4,
    nsec: buf.readUInt16LE(fileHeader + 2),
    sectionTable: optional + buf.readUInt16LE(fileHeader + 16),
    fileAlignment: optional + 36,
    dataDirectory: optional + (six4 ? 112 : 96),
    importDir: optional + (six4 ? 112 : 96) + 8,
  };
}

function sections(buf, ho) {
  const out = [];
  for (let i = 0; i < ho.nsec; i += 1) {
    const o = ho.sectionTable + i * 40;
    out.push({
      headerOffset: o,
      name: buf.subarray(o, o + 8).toString('latin1').replace(/\0+$/, ''),
      virtualSize: buf.readUInt32LE(o + 8),
      va: buf.readUInt32LE(o + 12),
      rawSize: buf.readUInt32LE(o + 16),
      raw: buf.readUInt32LE(o + 20),
    });
  }
  return out;
}

function sectionHoldingRva(secs, rva) {
  return secs.find((s) => rva >= s.va && rva < s.va + Math.max(s.virtualSize, s.rawSize)) ?? null;
}
function sectionCoveringOffset(secs, fileOffset) {
  return secs.find((s) => s.raw > 0 && fileOffset >= s.raw && fileOffset < s.raw + s.rawSize) ?? null;
}

/** Read one import directory: descriptors with their tables and every name/ordinal they resolve. */
function readDescriptors(pe, buf, ho, rva, size) {
  const tsize = ho.six4 ? 8 : 4;
  const ordBit = ho.six4 ? 0x8000000000000000n : 0x80000000n;
  const out = [];
  for (let off = pe.rvaToOffset(rva), guard = 0; guard < 512; off += size, guard += 1) {
    const ilt = buf.readUInt32LE(off);
    const nameRva = buf.readUInt32LE(off + (size === 20 ? 12 : 8));
    const iat = buf.readUInt32LE(off + (size === 20 ? 16 : 12));
    if (!nameRva || (!ilt && !iat)) break;
    const thunks = [];
    for (let t = pe.rvaToOffset(ilt || iat), k = 0; k < 8192; t += tsize, k += 1) {
      const value = ho.six4 ? buf.readBigUInt64LE(t) : BigInt(buf.readUInt32LE(t));
      if (value === 0n) break;
      if (value & BigInt(ordBit)) { thunks.push({ ordinal: Number(value & ~BigInt(ordBit)) }); continue; }
      const at = pe.rvaToOffset(Number(value & 0xffffffffn));
      thunks.push({ name: pe.cstring(at + 2), byNameAt: at });
    }
    out.push({ dll: pe.cstring(pe.rvaToOffset(nameRva)), nameRva, iltRva: ilt, iatRva: iat, descAt: off, thunks });
  }
  return out;
}

/**
 * File ranges we must not touch: the headers and section table, everything any data directory
 * describes, everything the import tables themselves reach, and every base-relocation target.
 */
function usedRanges(pe, buf, ho, descriptors) {
  const ranges = [];
  const add = (start, end) => { if (end > start) ranges.push([start, end]); };
  add(0, ho.sectionTable + ho.nsec * 40);
  for (let i = 0; i < DATADIRS; i += 1) {
    const rva = buf.readUInt32LE(ho.dataDirectory + i * 8);
    const size = buf.readUInt32LE(ho.dataDirectory + i * 8 + 4);
    if (!rva || !size) continue;
    add(pe.rvaToOffset(rva), pe.rvaToOffset(rva) + size);
  }
  const walk = (ds, size, nameAt, iltAt, iatAt) => {
    for (const d of ds) {
      add(d[nameAt], d[nameAt] + Buffer.byteLength(d.dll, 'latin1') + 1);
      const tsize = ho.six4 ? 8 : 4;
      for (const base of [d[iltAt], d[iatAt]]) if (base) add(pe.rvaToOffset(base), pe.rvaToOffset(base) + (d.thunks.length + 1) * tsize);
      for (const t of d.thunks) if (t.byNameAt !== undefined) add(t.byNameAt, t.byNameAt + 2 + Buffer.byteLength(t.name, 'latin1') + 1);
    }
  };
  walk(descriptors.imports, 20, 'nameRva', 'iltRva', 'iatRva');
  walk(descriptors.delay, 32, 'nameRva', 'iltRva', 'iatRva');
  const relocRva = buf.readUInt32LE(ho.dataDirectory + 5 * 8);
  const relocSize = buf.readUInt32LE(ho.dataDirectory + 5 * 8 + 4);
  if (relocRva && relocSize) {
    let p = pe.rvaToOffset(relocRva);
    const end = p + relocSize;
    while (p + 8 <= end) {
      const page = buf.readUInt32LE(p);
      const block = buf.readUInt32LE(p + 4);
      if (block < 8) break;
      for (let i = 0; i < (block - 8) / 2; i += 1) {
        const entry = buf.readUInt16LE(p + 8 + i * 2);
        if (entry >> 12 === 0) continue;
        add(pe.rvaToOffset(page + (entry & 0xfff)), pe.rvaToOffset(page + (entry & 0xfff)) + 2);
      }
      p += block;
    }
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

/** The first free range of `size` bytes inside the file data of the section that holds `at`. */
function findGap(secs, used, at, size) {
  const own = sectionCoveringOffset(secs, at);
  if (!own || own.raw === 0) return null;
  const lo = own.raw;
  const hi = own.raw + own.rawSize;
  let cursor = lo;
  for (const [start, end] of used) {
    if (end <= cursor) continue;
    if (start >= hi) break;
    if (start - cursor >= size) return cursor;
    cursor = Math.max(cursor, end);
  }
  return hi - cursor >= size ? cursor : null;
}

export async function shimImage(file, shims, options = {}) {
  const buf = await readFile(file);
  if (buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) return { file, changed: 0, reason: 'not a PE' };
  const pe = new PeFile(buf, file);
  if (!pe.isPe) return { file, changed: 0, reason: 'no NT header' };
  const ho = headerOffsets(buf);
  const importRva = buf.readUInt32LE(ho.importDir);
  if (!importRva) return { file, changed: 0, reason: 'no imports' };
  const descriptors = { imports: readDescriptors(pe, buf, ho, importRva, 20), delay: pe.delayImports() };
  if (descriptors.delay.length) {
    // Delay descriptors carry extra tables (INT/IAT/name in another order); do not touch those images
    // until the placement scan covers them.
    return { file, changed: 0, reason: `${descriptors.delay.length} delay-loaded descriptor(s) - not handled` };
  }

  const plans = shims.map((s) => ({ ...s, wanted: new Set(s.names), target: String(s.target).toLowerCase() }));
  const targets = [];
  const hits = [];
  const skipped = [];
  for (const d of descriptors.imports) {
    const plan = plans.find((p) => p.dll.toLowerCase() === d.dll.toLowerCase());
    if (!plan) continue;
    const moved = d.thunks.filter((t) => t.name && plan.wanted.has(t.name));
    if (!moved.length) continue;
    if (d.thunks.some((t) => t.ordinal !== undefined)) {
      // Ordinals belong to the original module's ordinal space: a descriptor imported by ordinal
      // cannot be asked of the kit. Skip this descriptor and say so; the gates keep the names visible.
      skipped.push({ dll: d.dll, names: moved.map((m) => m.name), because: 'imported by ordinal' });
      continue;
    }
    hits.push({ dll: d.dll, moved: moved.map((m) => m.name), forwards: d.thunks.map((t) => t.name), plan });
    targets.push(...moved.map((m) => `${d.dll}!${m.name} -> ${plan.target}.dll`));
  }
  if (!hits.length) {
    return skipped.length
      ? { file, changed: 0, skipped, reason: `ordinal imports in ${skipped.map((s) => s.dll).join(', ')}` }
      : { file, changed: 0, reason: 'nothing to move' };
  }

  // One string for our module, placed in dead space of the section that holds the import tables.
  const kitName = `${hits[0].plan.target}.dll`;
  const secs = sections(buf, ho);
  const gap = findGap(secs, usedRanges(pe, buf, ho, descriptors), pe.rvaToOffset(importRva), Buffer.byteLength(kitName, 'latin1') + 1);
  if (gap === null) return { file, changed: 0, skipped, reason: `no dead range in the section holding the imports (${kitName} needs ${kitName.length + 1} bytes)` };

  if (options.dryRun) return { file, changed: 0, dryRun: true, targets, skipped, forwards: forwardsOf(hits), reason: 'dry run' };

  Buffer.from(`${kitName}\0`, 'latin1').copy(buf, gap);
  const nameRva = (own) => own.va + (gap - own.raw);
  const own = sectionCoveringOffset(secs, gap);
  for (const h of hits) {
    const d = descriptors.imports.find((x) => x.dll === h.dll);
    buf.writeUInt32LE(nameRva(own), d.descAt + 12);
  }
  // The string may sit past a section's VirtualSize but inside its file data, which is what the
  // loader copies; declare it so the range is part of the section rather than an accident.
  const vaEnd = gap + Buffer.byteLength(kitName, 'latin1') + 1 - own.raw;
  if (vaEnd > own.virtualSize && vaEnd <= own.rawSize) buf.writeUInt32LE(alignUp(vaEnd, 8), own.headerOffset + 8);
  await writeFile(file, buf);

  // --- re-read and compare, slot by slot --------------------------------------------------------
  const after = new PeFile(await readFile(file), file);
  const problems = [];
  const readAgain = new Map();
  for (const d of after.imports()) {
    if (!d.dll) problems.push('a descriptor reads back with an empty module name');
    d.functions.forEach((f, k) => { if (f.name) readAgain.set(`${d.dll.toLowerCase()}@0x${(d.iatRva + k * (ho.six4 ? 8 : 4)).toString(16)}`, { name: f.name, from: d.dll.toLowerCase() }); });
  }
  if (!readAgain.size) problems.push('the rewritten import directory cannot be read back');
  for (const d of descriptors.imports) {
    const tsize = ho.six4 ? 8 : 4;
    const want = hits.some((h) => h.dll === d.dll) ? kitName : d.dll;
    d.thunks.forEach((t, k) => {
      if (!t.name) return;
      const got = readAgain.get(`${want.toLowerCase()}@0x${(d.iatRva + k * tsize).toString(16)}`);
      if (!got) problems.push(`0x${(d.iatRva + k * tsize).toString(16)} (${t.name} from ${d.dll}) is no longer bound to ${want}`);
      else if (got.name !== t.name) problems.push(`0x${(d.iatRva + k * tsize).toString(16)} resolves to ${got.name} instead of ${t.name}`);
    });
  }
  return { file, changed: hits.reduce((n, h) => n + h.moved.length, 0), targets, forwards: forwardsOf(hits), problems };
}

function forwardsOf(hits) {
  const out = [];
  for (const h of hits) {
    const host = h.dll.toLowerCase().replace(/\.dll$/, '');
    for (const name of h.forwards) if (name && !h.moved.includes(name)) out.push({ name, host, kit: h.plan.target });
  }
  return out;
}

/** Rows the kit implements, imported from a system DLL that exists but does not export the name. */
export async function shimPlan() {
  const table = await loadWin7Table();
  const byTarget = new Map();
  for (const row of table.functions) {
    if (row.kit !== 'win7fixups' || row.strategy === 'present') continue;
    // `win7 relink` substitutes the name inside the same module, which leaves the image alone; that
    // runs first, so a row it has reviewed as safe to rewrite in place must not pull a whole
    // descriptor over to the kit. Any other fallback row comes here.
    if (relinkHandles(row)) continue;
    const dll = `${String(row.host).toLowerCase().replace(/\.dll$/, '')}.dll`;
    if (/^(api-ms|ext-ms)-/.test(dll)) continue;
    if (!byTarget.has(dll)) byTarget.set(dll, { dll, names: [], target: 'win7fixups' });
    byTarget.get(dll).names.push(row.name);
  }
  return [...byTarget.values()].filter((p) => p.names.length);
}

async function walk(dir, depth = 0, out = []) {
  if (depth > 8) return out;
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, depth + 1, out);
    else if (/\.(exe|dll|node)$/i.test(e.name)) out.push(full);
  }
  return out;
}

export async function run(argv) {
  const dir = argv['--dir'];
  if (!dir) fail('usage: node tools/cli.mjs win7 shimimports --dir <directory> [--plan file.json] [--dry-run] [--report file.json] [--debug]');
  const plan = argv['--plan'] ? JSON.parse(await readFile(path.resolve(argv['--plan']), 'utf8')) : await shimPlan();
  if (!plan.length) { log('no shim imports planned (config/win7-missing.json has no matching rows)'); return { ok: true, changed: 0 }; }
  const options = { dryRun: argv['--dry-run'] === true, debug: argv['--debug'] === true };
  const files = await walk(path.resolve(dir));
  let changed = 0;
  const refused = [];
  const forwards = new Map();
  const applied = [];
  for (const file of files) {
    const result = await shimImage(file, plan, options);
    if (result.changed || result.dryRun) {
      changed += result.changed;
      applied.push({ file: path.relative(resolveRepo('.'), file).replace(/\\/g, '/'), targets: result.targets });
      log(`  ${path.relative(process.cwd(), file).replace(/\\/g, '/')}: ${result.changed || result.targets.length} import(s) via ${result.targets.join(', ')}`);
      for (const f of result.forwards ?? []) {
        const seen = forwards.get(f.name);
        if (seen && seen.host !== f.host) fail(`${path.basename(file)}: ${f.name} would be forwarded both to ${seen.host}.dll and to ${f.host}.dll — one export cannot serve both`);
        forwards.set(f.name, f);
      }
    }
    for (const p of result.problems ?? []) fail(`${file}: after rewrite, ${p}`);
    if (result.reason && result.reason !== 'nothing to move' && result.reason !== 'no imports') refused.push({ file: path.basename(file), reason: result.reason });
  }
  for (const r of refused) log(`  NOT REWRITTEN ${r.file}: ${r.reason}`);
  const report = {
    generatedBy: 'tools/win7/shimimports.mjs',
    target: plan[0]?.target ?? 'win7fixups',
    images: applied,
    forwards: [...forwards.values()].sort((a, b) => a.name.localeCompare(b.name)),
    refused,
  };
  const reportFile = path.resolve(argv['--report'] ?? resolveRepo('reports', 'win7-shimimports.json'));
  await mkdir(path.dirname(reportFile), { recursive: true });
  await writeFile(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  log(`shimimports: ${changed} import(s) re-attributed; ${forwards.size} forwarder(s) needed -> ${path.relative(process.cwd(), reportFile).replace(/\\/g, '/')}`);
  return { ok: true, changed, refused, forwards: forwards.size };
}
