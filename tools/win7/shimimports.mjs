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
import { loadExports, availableVersions } from './symbols.mjs';

const ALIGN = 16;
const alignUp = (value, a) => (value + a - 1) & ~(a - 1);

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
    sizeOfImage: optional + 56,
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
 * Space we may write a module name into: the file-backed tail of a section that is **past its
 * VirtualSize**. Those bytes are not part of the process image at all today - the loader stops at
 * VirtualSize and zero-fills the rest of the page - so nothing in the image can be reading them, and
 * claiming them (raising VirtualSize, never past the next section's RVA) cannot corrupt anything.
 * Anything inside a section's live range is off limits: an MSVC image's `.rdata` is dense, and a hole
 * between two import structures is still somebody's data. Measured: a name string placed in such a
 * hole made the packaged app stop at a breakpoint in its own startup, while the same image with only
 * the import re-attribution applied ran fine.
 */
function findSafeSlot(buf, ho, secs, size) {
  const byVa = [...secs].sort((a, b) => a.va - b.va);
  for (let i = 0; i < byVa.length; i += 1) {
    const s = byVa[i];
    if (!s.raw || !s.rawSize) continue;
    const cap = i + 1 < byVa.length ? byVa[i + 1].va - s.va : buf.readUInt32LE(ho.sizeOfImage) - s.va;
    const reach = Math.min(s.rawSize, Math.max(cap, 0));
    const free = reach - s.virtualSize;
    if (free < size) continue;
    const at = s.raw + s.virtualSize;
    if (buf.subarray(at, at + size).some((byte) => byte !== 0)) continue;
    return { at, section: s, virtualSize: s.virtualSize + size };
  }
  return null;
}

/** Read ImgDelayDescr entries (32 bytes): grAttrs(+0), szName(+4), phmod(+8), pIAT(+12), pINT(+16). */
function readDelayDescriptors(pe, buf, ho, delayRva) {
  const tsize = ho.six4 ? 8 : 4;
  const ordBit = ho.six4 ? 0x8000000000000000n : 0x80000000n;
  const out = [];
  for (let off = pe.rvaToOffset(delayRva), guard = 0; guard < 512; off += 32, guard += 1) {
    const grAttrs = buf.readUInt32LE(off);
    const nameRva = buf.readUInt32LE(off + 4);
    const iatRva = buf.readUInt32LE(off + 12);
    const intRva = buf.readUInt32LE(off + 16) || iatRva;
    if (!nameRva || (!intRva && !iatRva)) break;
    const thunks = [];
    for (let t = pe.rvaToOffset(intRva), k = 0; k < 8192; t += tsize, k += 1) {
      const value = ho.six4 ? buf.readBigUInt64LE(t) : BigInt(buf.readUInt32LE(t));
      if (value === 0n) break;
      if (value & BigInt(ordBit)) { thunks.push({ ordinal: Number(value & ~BigInt(ordBit)) }); continue; }
      const at = pe.rvaToOffset(Number(value & 0xffffffffn));
      thunks.push({ name: pe.cstring(at + 2) });
    }
    out.push({ dll: pe.cstring(pe.rvaToOffset(nameRva)), nameRva, iltRva: intRva, iatRva, descAt: off, thunks, delay: true, grAttrs });
  }
  return out;
}

export async function shimImage(file, shims, options = {}) {
  const buf = await readFile(file);
  if (buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) return { file, changed: 0, reason: 'not a PE' };
  const pe = new PeFile(buf, file);
  if (!pe.isPe) return { file, changed: 0, reason: 'no NT header' };
  const ho = headerOffsets(buf);
  const importRva = buf.readUInt32LE(ho.importDir);
  const delayRva = buf.readUInt32LE(ho.dataDirectory + 13 * 8);
  if (!importRva && !delayRva) return { file, changed: 0, reason: 'no imports' };

  const descriptors = {
    imports: importRva ? readDescriptors(pe, buf, ho, importRva, 20) : [],
    delay: delayRva ? readDelayDescriptors(pe, buf, ho, delayRva) : [],
  };

  // Delay-load descriptors Windows 7 cannot satisfy on its own are re-attributed like static ones
  // (szName field at +4 instead of +12; thunk arrays stay put, so every IAT/INT address is unchanged).
  // Delay-load helper calls GetProcAddress on the named module for each INT entry - the same contract
  // the kit answers for static descriptors. Previously these were skipped, and delayImports() was broken
  // and returned [], so delay gaps were invisible to every gate.
  let delayCtx = null;
  const getDelayCtx = async () => {
    if (delayCtx) return delayCtx;
    const win7 = options.win7 ?? (availableVersions().includes('6.1') ? await loadExports('6.1') : new Map());
    const policy = options.policyRows ?? (await loadWin7Table()).functions;
    const shipped = options.shipped ?? new Set();
    const policyImpl = new Set(policy.filter((r) => r.kit === 'win7fixups' && r.strategy !== 'present').map((r) => r.name));
    const ordByDll = new Map();
    for (const r of policy) {
      if (!r.delayOrdinal) continue;
      const host = `${String(r.host).toLowerCase().replace(/\.dll$/, '')}.dll`;
      if (!ordByDll.has(host)) ordByDll.set(host, new Map());
      ordByDll.get(host).set(Number(r.delayOrdinal), r);
    }
    const hostFor = (name, preferredDll) => {
      if (preferredDll && win7.get(preferredDll)?.has(name)) return preferredDll;
      for (const [dll, set] of win7) if (set.has(name)) return dll;
      return null;
    };
    delayCtx = { win7, shipped, policyImpl, ordByDll, hostFor };
    return delayCtx;
  };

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
      skipped.push({ dll: d.dll, names: moved.map((m) => m.name), because: 'imported by ordinal' });
      continue;
    }
    hits.push({ dll: d.dll, moved: moved.map((m) => m.name), forwards: d.thunks.map((t) => t.name), plan, descAt: d.descAt, nameFieldAt: d.descAt + 12, delay: false });
    targets.push(...moved.map((m) => `${d.dll}!${m.name} -> ${plan.target}.dll`));
  }

  const delayOrdinals = [];
  const delayNotes = [];
  if (descriptors.delay.length) {
    const ctx = await getDelayCtx();
    for (const d of descriptors.delay) {
      const dllLower = d.dll.toLowerCase();
      if (ctx.shipped.has(dllLower)) continue;
      if (!(d.grAttrs & 1)) { delayNotes.push({ dll: d.dll, because: 'delay descriptor is not RVA-based' }); continue; }

      const named = [...new Set(d.thunks.filter((t) => t.name).map((t) => t.name))];
      const ordinals = d.thunks.filter((t) => t.ordinal !== undefined);
      const moduleSet = ctx.win7.get(dllLower);
      const directlyOk = moduleSet && d.thunks.every((t) => t.name ? moduleSet.has(t.name) : moduleSet.has('#' + t.ordinal));
      if (directlyOk) continue;

      const kitNames = [];
      const forwardEntries = [];
      const ordItems = [];
      const missing = [];
      for (const name of named) {
        if (ctx.policyImpl.has(name)) { kitNames.push(name); continue; }
        const host = ctx.hostFor(name, dllLower);
        if (!host) { missing.push(name); continue; }
        forwardEntries.push({ name, host: host.replace(/\.dll$/, ''), kit: 'win7fixups' });
      }
      let ordBad = false;
      const ordMap = ctx.ordByDll.get(dllLower);
      for (const t of ordinals) {
        const row = ordMap?.get(t.ordinal);
        if (!row || !ctx.policyImpl.has(row.name)) { ordBad = true; break; }
        ordItems.push({ name: row.name, ordinal: t.ordinal });
        if (!kitNames.includes(row.name)) kitNames.push(row.name);
      }
      if (missing.length || ordBad) {
        delayNotes.push({ dll: d.dll, names: missing, because: missing.length ? 'delay symbol has neither kit implementation nor Win7 host' : 'delay ordinal not covered by policy row' });
        continue;
      }
      const count = Math.max(1, named.length || ordItems.length);
      hits.push({
        dll: d.dll,
        moved: kitNames,
        forwards: [],
        forwardEntries,
        plan: { target: 'win7fixups' },
        descAt: d.descAt,
        nameFieldAt: d.descAt + 4,
        delay: true,
        count,
      });
      for (const o of ordItems) delayOrdinals.push(o);
      targets.push(`delay:${d.dll}![${[...kitNames, ...forwardEntries.map((f) => f.name)].join(',')}] -> win7fixups.dll`);
    }
  }

  const kitName = 'win7fixups.dll';
  // Pre-existing descriptors that already point at the kit (e.g. when this tool is re-run on an image
  // it already rewrote) still define what the kit must export. Carry them into the report so the kit's
  // export set stays complete and shimimports is idempotent at the package level, not only on clean trees.
  const extraForwards = [];
  const extraOrdinals = [];
  {
    const ctx = await getDelayCtx();
    const noteOrd = (dllLower, ordinal, label) => {
      const row = ctx.ordByDll.get(dllLower)?.get(ordinal);
      if (row) { extraOrdinals.push({ name: row.name, ordinal }); return; }
      for (const m of ctx.ordByDll.values()) if (m.get(ordinal)) { extraOrdinals.push({ name: m.get(ordinal).name, ordinal }); return; }
      void label;
    };
    for (const d of descriptors.imports) {
      if (d.dll.toLowerCase() !== kitName.toLowerCase()) continue;
      for (const tk of d.thunks) {
        if (tk.name) {
          if (ctx.policyImpl.has(tk.name)) continue;
          const host = ctx.hostFor(tk.name, null);
          if (host) extraForwards.push({ name: tk.name, host: host.replace(/\.dll$/, ''), kit: kitName.replace(/\.dll$/, '') });
        } else if (tk.ordinal !== undefined) noteOrd(d.dll.toLowerCase(), tk.ordinal);
      }
    }
    if (descriptors.delay.length) {
      for (const d of descriptors.delay) {
        if (d.dll.toLowerCase() !== kitName.toLowerCase()) continue;
        for (const tk of d.thunks) {
          if (tk.name) {
            if (ctx.policyImpl.has(tk.name)) continue;
            const host = ctx.hostFor(tk.name, null);
            if (host) extraForwards.push({ name: tk.name, host: host.replace(/\.dll$/, ''), kit: kitName.replace(/\.dll$/, '') });
          } else if (tk.ordinal !== undefined) noteOrd(d.dll.toLowerCase(), tk.ordinal);
        }
      }
    }
  }
  const allForwards = [...forwardsOf(hits), ...extraForwards];
  const allOrdinals = [...delayOrdinals, ...extraOrdinals];

  if (!hits.length) {
    return {
      file,
      changed: 0,
      forwards: allForwards,
      ordinals: allOrdinals,
      skipped,
      delayNotes,
      reason: skipped.length
        ? `ordinal imports in ${skipped.map((s) => s.dll).join(', ')}`
        : (delayNotes.length ? `delay descriptors kept (unresolved on Win7): ${delayNotes.map((n) => n.dll).join(', ')}` : 'nothing to move'),
    };
  }

  const secs = sections(buf, ho);
  const slot = findSafeSlot(buf, ho, secs, Buffer.byteLength(kitName, 'latin1') + 1);
  if (!slot) return { file, changed: 0, skipped, delayNotes, reason: `no claimable section tail for ${kitName} (${kitName.length + 1} bytes of unmapped zero space needed)` };

  if (options.dryRun) return { file, changed: 0, dryRun: true, targets, skipped, ordinals: allOrdinals, delayNotes, forwards: allForwards, reason: 'dry run' };

  Buffer.from(`${kitName}\0`, 'latin1').copy(buf, slot.at);
  buf.writeUInt32LE(alignUp(slot.virtualSize, 8), slot.section.headerOffset + 8);
  const nameRva = slot.section.va + (slot.at - slot.section.raw);
  for (const h of hits) {
    buf.writeUInt32LE(nameRva, h.nameFieldAt);
  }
  await writeFile(file, buf);

  // --- re-read and compare, slot by slot (static and delay separately) -------------------------
  const after = new PeFile(await readFile(file), file);
  const problems = [];
  if (descriptors.imports.length) {
    const readAgain = new Map();
    for (const d of after.imports()) {
      if (!d.dll) problems.push('a descriptor reads back with an empty module name');
      d.functions.forEach((f, k) => { if (f.name) readAgain.set(`${d.dll.toLowerCase()}@0x${(d.iatRva + k * (ho.six4 ? 8 : 4)).toString(16)}`, { name: f.name }); });
    }
    if (!readAgain.size) problems.push('the rewritten import directory cannot be read back');
    for (const d of descriptors.imports) {
      const tsize = ho.six4 ? 8 : 4;
      const h = hits.find((x) => !x.delay && x.descAt === d.descAt);
      const want = h ? kitName : d.dll;
      d.thunks.forEach((t, k) => {
        if (!t.name) return;
        const got = readAgain.get(`${want.toLowerCase()}@0x${(d.iatRva + k * tsize).toString(16)}`);
        if (!got) problems.push(`0x${(d.iatRva + k * tsize).toString(16)} (${t.name} from ${d.dll}) is no longer bound to ${want}`);
        else if (got.name !== t.name) problems.push(`0x${(d.iatRva + k * tsize).toString(16)} resolves to ${got.name} instead of ${t.name}`);
      });
    }
  }
  if (descriptors.delay.length) {
    const afterDelay = after.delayImports();
    if (afterDelay.length !== descriptors.delay.length) {
      problems.push(`delay descriptor count changed: ${descriptors.delay.length} -> ${afterDelay.length}`);
    } else {
      descriptors.delay.forEach((d, i) => {
        const got = afterDelay[i];
        const h = hits.find((x) => x.delay && x.descAt === d.descAt);
        const wantDll = h ? kitName : d.dll;
        if (got.dll !== wantDll) problems.push(`delay descriptor ${i} module reads ${got.dll}, expected ${wantDll}`);
        if (got.iatRva !== d.iatRva || got.iltRva !== d.iltRva) problems.push(`delay descriptor ${i} thunk table RVA moved`);
        if (got.functions.length !== d.thunks.length) problems.push(`delay descriptor ${i} thunk count changed (${got.functions.length} vs ${d.thunks.length})`);
        d.thunks.forEach((t, k) => {
          const g = got.functions[k];
          if (!g) return;
          if (t.name !== undefined && g.name !== t.name) problems.push(`delay descriptor ${i} slot ${k} name changed: ${t.name} -> ${g.name}`);
          if (t.ordinal !== undefined && g.ordinal !== t.ordinal) problems.push(`delay descriptor ${i} slot ${k} ordinal changed`);
        });
      });
    }
  }
  return {
    file,
    changed: hits.reduce((n, h) => n + (h.count ?? h.moved.length), 0),
    targets,
    ordinals: allOrdinals,
    delayNotes,
    forwards: allForwards,
    problems,
  };
}

function forwardsOf(hits) {
  const out = [];
  for (const h of hits) {
    if (h.forwardEntries) { out.push(...h.forwardEntries); continue; }
    const host = h.dll.toLowerCase().replace(/\.dll$/, '');
    for (const name of h.forwards) if (name && !h.moved.includes(name)) out.push({ name, host, kit: h.plan.target });
  }
  return out;
}

/** Rows the kit implements, imported from a system DLL that exists but does not export the name, plus explicit semanticRedirects. */
export async function shimPlan() {
  const table = await loadWin7Table();
  const byTarget = new Map();
  for (const row of [...table.functions, ...(table.semanticRedirects ?? [])]) {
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
  if (!dir) fail('usage: node tools/cli.mjs win7 shimimports --dir <directory> [--plan file.json] [--dry-run] [--report file.json]');
  const plan = argv['--plan'] ? JSON.parse(await readFile(path.resolve(argv['--plan']), 'utf8')) : await shimPlan();
  const table = await loadWin7Table();
  const win7Map = availableVersions().includes('6.1') ? await loadExports('6.1') : new Map();
  const options = { dryRun: argv['--dry-run'] === true, debug: argv['--debug'] === true, win7: win7Map, policyRows: table.functions };
  const files = await walk(path.resolve(dir));
  options.shipped = new Set(files.map((f) => path.basename(f).toLowerCase()));
  let changed = 0;
  const refused = [];
  const forwards = new Map();
  const ordinals = new Map();
  const applied = [];
  for (const file of files) {
    const result = await shimImage(file, plan, options);
    if (result.changed || result.dryRun) {
      changed += result.changed;
      applied.push({ file: path.relative(resolveRepo('.'), file).replace(/\\/g, '/'), targets: result.targets });
      log(`  ${path.relative(process.cwd(), file).replace(/\\/g, '/')}: ${result.changed || result.targets.length} import(s) via ${result.targets.join(', ')}`);
    }
    for (const f of result.forwards ?? []) {
      const seen = forwards.get(f.name);
      if (seen && seen.host !== f.host) fail(`${path.basename(file)}: ${f.name} would be forwarded both to ${seen.host}.dll and to ${f.host}.dll — one export cannot serve both`);
      forwards.set(f.name, f);
    }
    for (const o of result.ordinals ?? []) ordinals.set(`${o.name}@${o.ordinal}`, o);
    for (const p of result.problems ?? []) fail(`${file}: after rewrite, ${p}`);
    if (result.reason && result.reason !== 'nothing to move' && result.reason !== 'no imports') refused.push({ file: path.basename(file), reason: result.reason, delayNotes: result.delayNotes });
  }
  for (const r of refused) log(`  NOT REWRITTEN ${r.file}: ${r.reason}`);
  const report = {
    generatedBy: 'tools/win7/shimimports.mjs',
    target: 'win7fixups',
    images: applied,
    forwards: [...forwards.values()].sort((a, b) => a.name.localeCompare(b.name)),
    ordinals: [...ordinals.values()].sort((a, b) => a.name.localeCompare(b.name)),
    refused,
  };
  const reportFile = path.resolve(argv['--report'] ?? resolveRepo('reports', 'win7-shimimports.json'));
  await mkdir(path.dirname(reportFile), { recursive: true });
  await writeFile(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  log(`shimimports: ${changed} import(s) re-attributed; ${forwards.size} forwarder(s), ${report.ordinals.length} ordinal export(s) needed -> ${path.relative(process.cwd(), reportFile).replace(/\\/g, '/')}`);
  return { ok: true, changed, refused, forwards: forwards.size };
}
