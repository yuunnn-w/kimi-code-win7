// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Shared filesystem/IO helpers for the maintainer CLIs under tools/.
// Everything here is dependency-free so `node tools/cli.mjs` works on a fresh clone.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function resolveRepo(...parts) {
  // A path someone typed on the command line is already a path. Joining it onto the repo root
  // produced nonsense like D:/repo/C:/Users/…/a.json, which then failed as "missing manifest".
  if (parts.length === 1 && path.isAbsolute(parts[0])) return parts[0];
  return path.join(repoRoot, ...parts);
}

export async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

export async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function readText(file) {
  return readFile(file, 'utf8');
}

export async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

/** Recursive listing of relative paths under `dir`; returns [] when `dir` is absent. */
export async function listFiles(dir, prefix = '') {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await listFiles(path.join(dir, entry.name), rel)));
    else if (entry.isFile()) out.push(rel);
  }
  return out.sort();
}

export async function sha256File(file) {
  const buf = await readFile(file);
  return createHash('sha256').update(buf).digest('hex');
}

export function fail(message) {
  const error = new Error(message);
  error.userVisible = true;
  throw error;
}

export function timestamp() {
  return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
}

export function log(...args) {
  console.log(...args);
}

export function warn(...args) {
  console.warn(`[warn] ${args.join(' ')}`);
}
