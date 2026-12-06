import type {Notebook} from '@typerionlabs/format';
import {readPyodideDistribution} from '@typerionlabs/python/distribution';
import {computeSha256} from '@typerionlabs/python/hash';
import {listPythonImports} from '@typerionlabs/python/imports';
import * as v from 'valibot';

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import type {PythonPackageCheck} from '#/types/python.ts';

/*
 * Types.
 */

/** A pinned correction to one vendored stub, applied once after the pack is verified. */
type StubCorrection = {
  readonly path: string;
  /** Global, so it corrects every match. */
  readonly pattern: RegExp;
  readonly replacement: string;
  /** How many matches the pinned stub has, so a refreshed pack can't drop a correction silently. */
  readonly count: number;
};

/*
 * Constants.
 */

/** A URL beside this module, so a bundler emits the pack as a file rather than inlining it. */
export const SCIENTIFIC_TYPES_URL = new URL('./vendor/python-types/pandas-numpy.json.gz', import.meta.url);
/** The expanded JSON's digest covers a server that sends the pack with `Content-Encoding: gzip`. */
const PACK_SHA256_BY_ENCODING = {
  gzip: '05b6057c931921baedd37e9d0cc2c61b5badc2c7bdcd13a29b9a69860663518f',
  json: '5253ce3a01495aa84b62593082091da7783903b6566e620485a6d621b0163771'
} as const;
const GZIP_MAGIC = [0x1f, 0x8b] as const;
const PACKAGE_VERSIONS: Readonly<Record<string, string>> = {
  numpy: '2.4.6',
  pandas: '3.0.2'
};
const EMPTY_SOURCES: ReadonlyMap<string, string> = new Map();
/**
 * pandas-stubs types a Series' `idxmax` and `idxmin` as `Hashable`, which no `.loc` overload accepts,
 * so `df.loc[df[column].idxmax()]` is refused although pandas runs it. A label is any hashable value,
 * so `Any` keeps that idiom valid without loosening the indexers themselves.
 */
const STUB_CORRECTIONS: readonly StubCorrection[] = [
  {
    path: 'pandas-stubs/core/series.pyi',
    pattern: /(def idx(?:max|min)\([^)]*\) -> )Hashable(: \.\.\.)/g,
    replacement: '$1Any$2',
    count: 2
  }
];

/*
 * Schemas.
 */

const sourcesSchema = v.record(v.string(), v.string());

/**
 * Creates a provider of pinned pandas and NumPy declarations. They stay absent until an imported
 * package needs them, so the pack is read only then, and once.
 */
export function createScientificPythonTypes(
  fetchFile: typeof fetch,
  readPack: () => Promise<Uint8Array<ArrayBuffer>>
) {
  const state: {sources?: Promise<ReadonlyMap<string, string>>} = {};
  return async (notebook: Notebook, packages: PythonPackageCheck): Promise<ReadonlyMap<string, string>> => {
    const imports = notebook.cells.flatMap(cell =>
      CHECKING_LANGUAGES[cell.language].packageResolver === 'pypi'
        ? listPythonImports(cell.source).map(entry => entry.module)
        : []
    );
    const names = [...imports, ...(packages.environment?.pyodide.map(pin => pin.name) ?? [])];
    if (!names.some(name => Object.hasOwn(PACKAGE_VERSIONS, name)) || packages.packageFailures.length > 0) {
      return EMPTY_SOURCES;
    }
    const catalog = await readPyodideDistribution(fetchFile);
    for (const [name, version] of Object.entries(PACKAGE_VERSIONS)) {
      if (catalog.packages.get(name)?.version !== version) {
        throw new Error(`The Python type pack needs updating for Pyodide's ${name}.`);
      }
    }
    const reading = state.sources ?? readSources(readPack);
    state.sources = reading;
    return reading.catch(error => {
      // A failed read, such as a dropped connection, is retried by the next check.
      if (state.sources === reading) {
        state.sources = undefined;
      }
      throw error;
    });
  };
}

/*
 * Helpers.
 */

/** @sideEffect Reads and verifies the vendored type data before expanding it. */
async function readSources(
  readPack: () => Promise<Uint8Array<ArrayBuffer>>
): Promise<ReadonlyMap<string, string>> {
  const bytes = await readPack();
  const encoding = bytes[0] === GZIP_MAGIC[0] && bytes[1] === GZIP_MAGIC[1] ? 'gzip' : 'json';
  if ((await computeSha256(bytes, 'hex')) !== PACK_SHA256_BY_ENCODING[encoding]) {
    throw new Error('The Python type pack does not match its pinned SHA-256.');
  }
  const raw: unknown = JSON.parse(await expandPack(bytes, encoding));
  const parsed = v.safeParse(sourcesSchema, raw);
  if (!parsed.success) {
    throw new Error('The Python type pack has an invalid source table.');
  }
  const sources = new Map(Object.entries(parsed.output));
  for (const correction of STUB_CORRECTIONS) {
    const source = sources.get(correction.path) ?? '';
    if (source.match(correction.pattern)?.length !== correction.count) {
      throw new Error(`The Python type pack's correction to ${correction.path} no longer applies.`);
    }
    sources.set(correction.path, source.replace(correction.pattern, correction.replacement));
  }
  return sources;
}

async function expandPack(bytes: Uint8Array<ArrayBuffer>, encoding: 'gzip' | 'json'): Promise<string> {
  if (encoding === 'json') {
    return new TextDecoder().decode(bytes);
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}
