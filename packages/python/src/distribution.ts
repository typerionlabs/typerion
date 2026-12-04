import * as v from 'valibot';

import {computeSha256} from '#/hash.ts';
import {PythonPackageError} from '#/packageErrors.ts';
import {normalizePythonPackageName} from '#/packageNames.ts';
import type {PythonBuiltinPackage, PythonDistribution} from '#/types/packages.ts';

/*
 * Types.
 */

/** A pinned file's bytes, which the reader has checked against `sha256` in this realm. */
export type CheckedFileReader = (file: {
  readonly url: string;
  readonly sha256: string;
}) => Promise<ArrayBuffer>;

/*
 * Constants.
 */

export const PYODIDE_VERSION = '314.0.7';
export const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
export const MICROPIP_VERSION = '0.11.1';

/** These bytes fix the interpreter and its complete built-in package catalog together. */
export const PYODIDE_CORE_FILES = {
  loader: {name: 'pyodide.mjs', sha256: 'bx1g979Sm+swDw9HmDySHTmCNjZAuiCvDjjv3dvGYQk='},
  module: {name: 'pyodide.asm.mjs', sha256: '983I7OgGeM63EvjmXr5tOoMgOhgMOZhl9JYSoFFpNjU='},
  wasm: {name: 'pyodide.asm.wasm', sha256: 'zDbjyrBP38mmP/E+tS6uK5Eb9GwCXMeygfOUvT3h1eY='},
  stdlib: {name: 'python_stdlib.zip', sha256: '+hlX5XdwaPxPdDf5bYYK4vvpwZcyugbITgBOwW3X3Xo='},
  lock: {name: 'pyodide-lock.json', sha256: 'XcL8EZEIvBSMdFfchudnW1yH4cr9QgucNMHq73s2wBA='}
} as const;

const SHA256 = v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/));
const PACKAGE_SCHEMA = v.object({
  name: v.string(),
  version: v.string(),
  sha256: SHA256,
  file_name: v.string(),
  imports: v.array(v.string()),
  depends: v.array(v.string())
});
const ENTRIES_SCHEMA = v.array(v.strictTuple([v.string(), PACKAGE_SCHEMA]));
const LOCK_SCHEMA = v.object({packages: v.custom<Record<string, unknown>>(checkIsRecord)});

const distributions = new WeakMap<object, Promise<PythonDistribution>>();

/**
 * One pinned interpreter artifact, fetched and verified, or read through `readCheckedFile`, which
 * verifies the bytes in this realm itself, so they are hashed once.
 * @sideEffect Fetches or reads the artifact.
 */
export async function readPyodideFile(
  name: keyof typeof PYODIDE_CORE_FILES,
  fetchFile: typeof fetch,
  readCheckedFile?: CheckedFileReader
): Promise<ArrayBuffer> {
  const file = PYODIDE_CORE_FILES[name];
  const url = `${PYODIDE_URL}${file.name}`;
  if (readCheckedFile !== undefined) {
    return readCheckedFile({url, sha256: file.sha256});
  }
  const bytes = await (async () => {
    try {
      const response = await fetchFile(url);
      if (!response.ok) {
        throw new Error(`The file server answered ${response.status}.`);
      }
      return await response.arrayBuffer();
    } catch (cause) {
      throw new PythonPackageError('network', `${url} didn't load: ${String(cause)}`, {cause});
    }
  })();
  const actual = await computeSha256(bytes, 'base64');
  if (actual !== file.sha256) {
    throw new Error(`${url} isn't the file Typerion pinned: its SHA-256 is ${actual}.`);
  }
  return bytes;
}

/**
 * Metadata verification never imports or initializes the interpreter.
 * @sideEffect Fetches the pinned catalog.
 */
export function readPyodideDistribution(
  fetchFile: typeof fetch,
  readCheckedFile?: CheckedFileReader
): Promise<PythonDistribution> {
  const source = readCheckedFile ?? fetchFile;
  let pending = distributions.get(source);
  if (pending !== undefined) {
    return pending;
  }
  pending = readDistribution(fetchFile, readCheckedFile).catch((error: unknown) => {
    if (distributions.get(source) === pending) {
      distributions.delete(source);
    }
    throw error;
  });
  distributions.set(source, pending);
  return pending;
}

/*
 * Helpers.
 */

/** @sideEffect Downloads the catalog and verifies its schema after its digest. */
async function readDistribution(
  fetchFile: typeof fetch,
  readCheckedFile: CheckedFileReader | undefined
): Promise<PythonDistribution> {
  const bytes = await readPyodideFile('lock', fetchFile, readCheckedFile);
  const lock: unknown = JSON.parse(new TextDecoder().decode(bytes));
  const parsed = v.safeParse(LOCK_SCHEMA, lock);
  if (!parsed.success) {
    throw new Error('The pinned Python package catalog has an invalid package table.');
  }
  const entries = v.safeParse(ENTRIES_SCHEMA, Object.entries(parsed.output.packages));
  if (!entries.success) {
    throw new Error('The pinned Python package catalog has an invalid package entry.');
  }
  const packages = new Map<string, PythonBuiltinPackage>();
  const modules = new Set<string>();
  for (const [key, entry] of entries.output) {
    packages.set(key, {
      name: normalizePythonPackageName(entry.name),
      version: entry.version,
      sha256: entry.sha256,
      fileName: entry.file_name,
      imports: entry.imports,
      depends: entry.depends
    });
    for (const module of entry.imports) {
      const root = module.split('.')[0];
      if (root !== undefined) {
        modules.add(root);
      }
    }
  }
  return {lock, packages, modules};
}

function checkIsRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
