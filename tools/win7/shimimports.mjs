// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make win7-shimimports` — move imports of functions a Windows version does not export over to a
// DLL that does, by rewriting the image's import directory.
//
// `win7-relink` handles the easy case (the replacement exists in the same system DLL, so the name
// can be substituted in place). The harder case is an import of a function that exists nowhere on
// that OS: the only fix for a prebuilt image is to re-attribute the import to our own module, which
// means splitting an import descriptor — one descriptor names exactly one DLL.
//
// Placement, in order of preference:
//   1. the slack after the existing import structures inside the same section (most MSVC/Chromium
//      images have hundreds of KB there);
//   2. otherwise a new section appended to the image — the msys runtime's import directory sits in a
//      small .idata with 1.5 KB free where 6.7 KB is needed, and silently truncating or corrupting
//      the image is worse than adding a section.
// IMAGE_IMPORT_BY_NAME records are never moved: the new tables only reference their RVAs.
// Every rewrite is re-parsed and compared against the plan; a mismatch fails the build.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fail, log } from '../lib/fsx.mjs';
import { PeFile } from '../lib/pe.mjs';

const ALIGN = 16;

/* Names win7-relink resolves inside the same system DLL; moving them to another module would be wrong. */
const RELINK_ONLY = new Set(['GetSystemTimePreciseAsFileTime', 'SetProcessDpiAwarenessContext']);

function headerOffsets(buf) {
  const sig = buf.readUInt32LE(0x3c);
  const fileHeader = sig + 4;
  const optional = fileHeader + 20;
  const magic = buf.readUInt16LE(optional);
  const sizeOfOptional = buf.readUInt16LE(fileHeader + 16);
  return {
    sig,
    fileHeader,
    optional,
    six4: magic === 0x20b,
    nsec: buf.readUInt16LE(fileHeader + 2),
    sectionTable: optional + sizeOfOptional,
    // COFF optional header: same offsets for both formats up to SizeOfStackReserve
    sectionAlignment: optional + 32,
    fileAlignment: optional + 36,
    sizeOfImage: optional + 56,
    dataDirectory: optional + (magic === 0x20b ? 112 : 96),
  };
}

const alignUp = (value, a) => (value + a - 1) & ~(a - 1);

let argvAllowRiskyPlacement = false;

export async function shimImage(file, shims) {
  const buf = await readFile(file);
  if (buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) return { file, changed: 0, reason: 'not a PE' };
  const pe = new PeFile(buf, file);
  if (!pe.isPe) return { file, changed: 0, reason: 'no NT header' };
  const header = pe.ntHeader;
  if (!header.importRva) return { file, changed: 0, reason: 'no imports' };
  const ho = headerOffsets(buf);
  const tsize = ho.six4 ? 8 : 4;
  const ordBit = ho.six4 ? 0x8000000000000000n : 0x80000000n;

  // --- read the existing directory into plain data ----------------------------------------------
  const descriptors = [];
  const importRva = buf.readUInt32LE(ho.dataDirectory + 8);
  let off = pe.rvaToOffset(importRva);
  for (let guard = 0; guard < 512; guard += 1, off += 20) {
    const original = buf.readUInt32LE(off);
    const nameRva = buf.readUInt32LE(off + 12);
    const first = buf.readUInt32LE(off + 16);
    if (!nameRva || (!original && !first)) break;
    const dll = pe.cstring(pe.rvaToOffset(nameRva));
    const thunks = [];
    for (let t = pe.rvaToOffset(original || first), k = 0; k < 8192; t += tsize, k += 1) {
      const value = six4read(buf, t, ho.six4);
      if (value === 0n) break;
      if (value & BigInt(ordBit)) { thunks.push({ ordinal: Number(value & ~BigInt(ordBit)) }); continue; }
      const at = pe.rvaToOffset(Number(value & 0xffffffffn));
      thunks.push({ name: pe.cstring(at + 2), byNameAt: at });
    }
    descriptors.push({ dll, iltRva: original, iatRva: first, thunks });
  }

  // --- decide the moves ------------------------------------------------------------------------
  const plans = shims.map((s) => ({ ...s, wanted: new Set(s.names) }));
  const moved = [];
  for (const descriptor of descriptors) {
    const plan = plans.find((p) => p.dll.toLowerCase() === descriptor.dll.toLowerCase());
    if (!plan) continue;
    const keep = [];
    for (const thunk of descriptor.thunks) {
      if (thunk.name && plan.wanted.has(thunk.name)) moved.push({ target: plan.target, thunk });
      else keep.push(thunk);
    }
    descriptor.keep = keep;
  }
  if (!moved.length) return { file, changed: 0, reason: 'nothing to move' };

  const byTarget = new Map();
  for (const m of moved) {
    if (!bySetKey(byTarget, m.target)) byTarget.set(String(m.target).toLowerCase(), []);
    byTarget.get(String(m.target).toLowerCase()).push(m.thunk);
  }
  const outDescs = descriptors.map((d) => ({ dll: d.dll, thunks: d.keep ?? d.thunks }));
  for (const [target, thunks] of byTarget) outDescs.push({ dll: `${String(target).toLowerCase()}.dll`, thunks });

  // Every block we lay out is padded up to ALIGN; leaving that out under-counted the space for
  // images with hundreds of imported names, and the write ran off the end of the scratch buffer.
  const block = (size) => alignUp(size, ALIGN);
  const needed =
    block(outDescs.length * 20 + 20) +
    outDescs.reduce((n, d) => n + 2 * block((d.thunks.length + 1) * tsize), 0) +
    [...byTarget.keys()].reduce((n, t) => n + block(t.length + 5), 0) +
    1024;

  // the image may be grown by the placement strategy; keep one mutable reference
  const host = { buf };
  const outBuf0 = host.buf;

  // --- choose placement ------------------------------------------------------------------------
  let regionEnd = pe.rvaToOffset(importRva) + descriptors.length * 20 + 20;
  const note = (at) => { if (at > regionEnd) regionEnd = at; };
  for (const d of descriptors) {
    for (const base of [d.iltRva, d.iatRva]) if (base) note(pe.rvaToOffset(base) + (d.thunks.length + 1) * tsize);
    for (const t of d.thunks) if (t.byNameAt !== undefined) note(t.byNameAt + 2 + Buffer.byteLength(t.name, 'latin1') + 1);
  }
  const own = sectionHolding(pe, header, importRva);
  if (!own) return { file, changed: 0, reason: 'cannot locate the section holding the imports' };

  let startAt = alignUp(regionEnd, ALIGN);
  let rvaOf;
  let placedHeader = -1;
  let placedVa = 0;
  if (startAt + needed <= own.raw + own.rawSize) {
    rvaOf = (fileOffset) => own.va + (fileOffset - own.raw);
  } else {
    // Prefer extending the last section in file order: the mapping inside a section is
    // off -> va + (off - raw), so nothing about the image layout changes, and images produced by
    // GNU ld (the bundled msys runtime) refuse to load once a section header is added - and their
    // section tables have no room for one regardless.
    if (!argvAllowRiskyPlacement) return { file, changed: 0, reason: `no room in ${own.name} (need ${needed}); refusing to grow or append a section until it is verified on the target OS (pass --allow-unsafe-placement to try)` };
    const grown = extendLastSection(buf, ho, needed);
    if (grown) {
      startAt = grown.raw;
      rvaOf = (fileOffset) => grown.va + (fileOffset - grown.raw);
      host.buf = grown.buf;
    } else {
      const placed = appendSection(buf, ho, alignUp(needed * 2 + 4096, 16));
      if (!placed) return { file, changed: 0, reason: `no room in ${own.name} (need ${needed}); extending and appending both impossible` };
      startAt = placed.raw;
      placedHeader = placed.headerOffset;
      placedVa = placed.va;
      rvaOf = (fileOffset) => placed.va + (fileOffset - placed.raw);
    }
  }


  // --- lay it out ------------------------------------------------------------------------------
  const scratchStart = startAt;
  let cursor = scratchStart;
  const alloc = (size) => { const at = cursor; cursor += alignUp(size, ALIGN); return at; };
  const scratch = Buffer.alloc(needed * 2 + 4096);
  const at_ = (abs) => abs - scratchStart;

  const descTableAt = alloc(outDescs.length * 20 + 20);
  const written = [];
  for (const d of outDescs) {
    const iltAt = alloc((d.thunks.length + 1) * tsize);
    const iatAt = alloc((d.thunks.length + 1) * tsize);
    for (let i = 0; i < d.thunks.length; i += 1) {
      const thunk = d.thunks[i];
      const value = thunk.name ? BigInt(rvaOfAny(outBuf0, ho, thunk.byNameAt)) : (BigInt(thunk.ordinal) | BigInt(ordBit));
      if (ho.six4) {
        scratch.writeBigUInt64LE(value, at_(iltAt) + i * 8);
        scratch.writeBigUInt64LE(value, at_(iatAt) + i * 8);
      } else {
        scratch.writeUInt32LE(Number(value), at_(iltAt) + i * 4);
        scratch.writeUInt32LE(Number(value), at_(iatAt) + i * 4);
      }
    }
    const nameBuf = Buffer.from(`${d.dll}\0`, 'latin1');
    const nameAt = alloc(nameBuf.length);
    nameBuf.copy(scratch, at_(nameAt));
    const base = at_(descTableAt) + written.length * 20;
    scratch.writeUInt32LE(rvaOf(iltAt), base);
    scratch.writeUInt32LE(0, base + 4);            // TimeDateStamp: unbound, re-resolve at load
    scratch.writeUInt32LE(0, base + 8);            // ForwarderChain
    scratch.writeUInt32LE(rvaOf(nameAt), base + 12);
    scratch.writeUInt32LE(rvaOf(iatAt), base + 16);
    written.push({ dll: d.dll, count: d.thunks.length });
  }
  scratch.fill(0, at_(descTableAt) + written.length * 20, at_(descTableAt) + written.length * 20 + 20);

  // The image may have grown (appended section at EOF); keep a single buffer variable.
  let outBuf = host.buf;
  // SizeOfRawData is rounded up to FileAlignment, so the file must be padded to match:
  // a section header that claims more bytes than the file holds is rejected with STATUS_INVALID_IMAGE_FORMAT.
  const fileAlignment = outBuf0.readUInt32LE(ho.fileAlignment) || 0x200;
  const payloadEnd = startAt + Math.max(cursor - scratchStart, alignUp(cursor - scratchStart, fileAlignment));
  if (outBuf.length < payloadEnd) {
    const grown = Buffer.alloc(payloadEnd + 64);
    outBuf.copy(grown, 0);
    outBuf = grown;
  }
  scratch.copy(outBuf, startAt, 0, Math.min(scratch.length, payloadEnd - startAt));
  outBuf.writeUInt32LE(rvaOf(descTableAt), ho.dataDirectory + 8);
  outBuf.writeUInt32LE(written.length * 20 + 20, ho.dataDirectory + 12);
  await writeFile(file, outBuf);

  // --- verify ----------------------------------------------------------------------------------
  const after = new PeFile(await readFile(file), file);
  const afterImports = after.imports();
  if (after.ntHeader.importRva && afterImports.length === 0) {
    return { file, changed: moved.length, problems: ['the rewritten image has an import directory that cannot be read back'] };
  }
  const found = new Map(afterImports.map((i) => [i.dll.toLowerCase(), new Set(i.functions.map((f) => f.name).filter(Boolean))]));
  const problems = [];
  for (const [target2, thunks] of byTarget) {
    const set = found.get(`${String(target2).toLowerCase()}.dll`);
    if (!set) { problems.push(`no import from ${target2}.dll after rewriting`); continue; }
    for (const t of thunks) if (!set.has(t.name)) problems.push(`${t.name} is no longer imported from ${target2}.dll`);
  }
  for (const plan of plans) {
    const stillThere = found.get(plan.dll.toLowerCase());
    for (const name of plan.wanted) if (stillThere?.has(name)) problems.push(`${name} still imported from ${plan.dll}`);
  }
  return { file, changed: moved.length, written, problems };
}


/* Map any file offset to its RVA through the section table: an image's IMAGE_IMPORT_BY_NAME records
   can live in a different section than the import directory itself (msys's .idata vs .rdata), so a
   single-section closure silently produces wrong RVAs. */
function rvaOfAny(buf, ho, fileOffset) {
  const nsec = buf.readUInt16LE(ho.fileHeader + 2);
  for (let i = 0; i < nsec; i += 1) {
    const o = ho.sectionTable + i * 40;
    const raw = buf.readUInt32LE(o + 20);
    const rawSize = buf.readUInt32LE(o + 16);
    if (raw > 0 && fileOffset >= raw && fileOffset < raw + rawSize) return buf.readUInt32LE(o + 12) + (fileOffset - raw);
  }
  return fileOffset;
}

function bySetKey(map, key) { return map.has(String(key).toLowerCase()); }

function six4read(buf, at, six4) {
  return six4 ? buf.readBigUInt64LE(at) : BigInt(buf.readUInt32LE(at));
}

function sectionHolding(pe, header, rva) {
  const sig = pe.dv.getUint32(0x3c, true);
  const nsec = pe.dv.getUint16(sig + 6, true);
  const sizeOfOptional = pe.dv.getUint16(sig + 20, true);
  const table = sig + 4 + 20 + sizeOfOptional;
  for (let i = 0; i < nsec; i += 1) {
    const o = table + i * 40;
    const name = pe.buf.subarray(o, o + 8).toString('latin1').replace(/\0+$/, '');
    const virtualSize = pe.dv.getUint32(o + 8, true);
    const va = pe.dv.getUint32(o + 12, true);
    const rawSize = pe.dv.getUint32(o + 16, true);
    const raw = pe.dv.getUint32(o + 20, true);
    if (rva >= va && rva < va + Math.max(virtualSize, rawSize)) return { name, va, virtualSize, raw, rawSize };
  }
  return null;
}


/**
 * Grow the section that ends last in the file and put the new tables in that extension.
 * Inside a section the loader maps file bytes to RVAs 1:1 from (raw, va), so appended bytes get
 * RVAs at va + (rawSize .. rawSize + span) as long as VirtualSize and SizeOfRawData are raised to
 * cover them. Nothing else in the image moves.
 */
function extendLastSection(buf, ho, size) {
  const fileAlignment = buf.readUInt32LE(ho.fileAlignment) || 0x200;
  const sectionAlignment = buf.readUInt32LE(ho.sectionAlignment) || 0x1000;
  const nsec = buf.readUInt16LE(ho.fileHeader + 2);
  let last = -1;
  let maxRawEnd = 0;
  let maxVaEnd = 0;
  for (let i = 0; i < nsec; i += 1) {
    const o = ho.sectionTable + i * 40;
    const raw = buf.readUInt32LE(o + 20);
    const rawSize = buf.readUInt32LE(o + 16);
    if (raw + rawSize > maxRawEnd) {
      maxRawEnd = raw + rawSize;
      last = i;
    }
    maxVaEnd = Math.max(maxVaEnd, buf.readUInt32LE(o + 12) + alignUp(Math.max(buf.readUInt32LE(o + 8), rawSize), sectionAlignment));
  }
  if (last < 0) return null;
  const o = ho.sectionTable + last * 40;
  const name = buf.subarray(o, o + 8).toString('latin1').replace(/\0+$/, '');
  if (name === '.reloc' || name === '.rsrc') return null; // loader-sized sections: do not stretch them
  const raw = buf.readUInt32LE(o + 20);
  const rawSize = buf.readUInt32LE(o + 16);
  const va = buf.readUInt32LE(o + 12);
  const virtualSize = buf.readUInt32LE(o + 8);
  const imageBase = ho.six4 ? buf.readBigUInt64LE(ho.optional + 24) : BigInt(buf.readUInt32LE(ho.optional + 28));
  const congruent = ((BigInt(va) - imageBase) % BigInt(fileAlignment)) === (BigInt(raw) % BigInt(fileAlignment));
  if (!congruent) return null;

  const at = maxRawEnd;
  const out = Buffer.alloc(Math.max(buf.length, at + alignUp(size, fileAlignment)));
  buf.copy(out, 0);
  const span = at + alignUp(size, fileAlignment) - raw;
  out.writeUInt32LE(Math.max(virtualSize, at + size - raw), o + 8);
  out.writeUInt32LE(span, o + 16);
  out.writeUInt32LE(va + alignUp(at + size - raw, sectionAlignment), ho.sizeOfImage);
  return { buf: out, raw: at, va };
}

function appendSection(buf, ho, size) {
  const fileAlignment = buf.readUInt32LE(ho.fileAlignment) || 0x200;
  const sectionAlignment = outBuf0.readUInt32LE(ho.sectionAlignment) || 0x1000;
  const nsec = buf.readUInt16LE(ho.fileHeader + 2);
  const tableEnd = ho.sectionTable + nsec * 40;

  let maxRawEnd = 0;
  let maxVaEnd = 0;
  for (let i = 0; i < nsec; i += 1) {
    const o = ho.sectionTable + i * 40;
    maxRawEnd = Math.max(maxRawEnd, buf.readUInt32LE(o + 20) + buf.readUInt32LE(o + 16));
    maxVaEnd = Math.max(maxVaEnd, buf.readUInt32LE(o + 12) + alignUp(buf.readUInt32LE(o + 8) || buf.readUInt32LE(o + 16), sectionAlignment));
  }
  // A new section header has to fit between the section table and the first section's raw data.
  // Sections with PointerToRawData 0 (e.g. .bss in images produced by GNU ld) are not file data and
  // must not be counted, or the gap looks negative when 72 bytes are actually free.
  let firstRaw = Infinity;
  for (let i = 0; i < nsec; i += 1) {
    const raw = buf.readUInt32LE(ho.sectionTable + i * 40 + 20);
    if (raw > 0) firstRaw = Math.min(firstRaw, raw);
  }
  if (firstRaw === Infinity || firstRaw - tableEnd < 40) return null;

  const raw = alignUp(Math.max(maxRawEnd, buf.length), fileAlignment);
  const va = alignUp(maxVaEnd, sectionAlignment);
  const o = tableEnd;
  Buffer.from('.kmpatch\0\0\0\0', 'latin1').copy(buf, o, 0, 8);
  buf.writeUInt32LE(size, o + 8);                 // VirtualSize
  buf.writeUInt32LE(va, o + 12);                  // VirtualAddress
  buf.writeUInt32LE(alignUp(size, fileAlignment), o + 16); // SizeOfRawData
  buf.writeUInt32LE(raw, o + 20);                 // PointerToRawData
  buf.writeUInt32LE(0xc0000040, o + 36);          // READ_WRITE | INITIALIZED_DATA
  buf.writeUInt16LE(nsec + 1, ho.fileHeader + 2);
  buf.writeUInt32LE(va + alignUp(size, sectionAlignment), ho.sizeOfImage);
  return { raw, va, headerOffset: o };
}

export async function run(argv) {
  const dir = argv['--dir'];
  if (!dir) fail('usage: node tools/cli.mjs win7 shimimports --dir <directory> [--plan file.json]');
  argvAllowRiskyPlacement = argv['--allow-unsafe-placement'] === true;
  const plan = argv['--plan'] ? JSON.parse(await readFile(path.resolve(argv['--plan']), 'utf8')) : await defaultPlan();
  if (!plan.length) { log('no shim imports planned (config/win7-missing.json has no matching rows)'); return { ok: true, changed: 0 }; }
  const files = await walk(path.resolve(dir));
  let changed = 0;
  const skipped = [];
  for (const file of files) {
    const result = await shimImage(file, plan);
    if (result.changed) {
      changed += result.changed;
      log(`  ${path.relative(process.cwd(), file).replace(/\\/g, '/')}: moved ${result.changed} import(s) -> ${result.written.filter((w) => w.count && w.dll.includes('win7fixups')).map((w) => w.dll).join(', ') || 'relocated'}`);
    }
    for (const p of result.problems ?? []) fail(`${result.file}: after rewrite, ${p}`);
    if (result.reason && result.reason !== 'nothing to move' && result.reason !== 'no imports') skipped.push({ file: path.basename(file), reason: result.reason });
  }
  for (const sk of skipped) log(`  NOT REWRITTEN ${sk.file}: ${sk.reason}`);
  log(`shimimports: ${changed} import(s) re-pointed${skipped.length ? `, ${skipped.length} image(s) refused` : ''}`);
  return { ok: skipped.length === 0, changed, refused: skipped };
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

/** Rows the kit implements, imported from a system DLL that exists but lacks the name. */
async function defaultPlan() {
  const table = await (await import('../lib/win7table.mjs')).loadWin7Table();
  const byTarget = new Map();
  for (const row of table.functions) {
    if (row.kit !== 'win7fixups' || row.strategy === 'present') continue;
    if (row.strategy === 'fallback' && row.forwardTo && RELINK_ONLY.has(row.name)) continue;
    const dll = String(row.host).toLowerCase().replace(/\.dll$/, '') + '.dll';
    if (/^(api-ms|ext-ms)-/.test(dll)) continue;
    if (!byTarget.has(dll)) byTarget.set(dll, { dll, names: [], target: 'win7fixups' });
    byTarget.get(dll).names.push(row.name);
  }
  return [...byTarget.values()].filter((p) => p.names.length);
}
