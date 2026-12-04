import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';

import type {Notebook} from '@typerionlabs/format';
import {readPyodideDistribution} from '@typerionlabs/python/distribution';
import {listPythonImports} from '@typerionlabs/python/imports';
import * as v from 'valibot';

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import type {PythonPackageCheck} from '#/types/python.ts';

/*
 * Constants.
 */

const PACK_URL = new URL('./vendor/python-types/pandas-numpy.json.gz', import.meta.url);
const PACK_SHA256 = '05b6057c931921baedd37e9d0cc2c61b5badc2c7bdcd13a29b9a69860663518f';
const PACKAGE_VERSIONS: Readonly<Record<string, string>> = {
  numpy: '2.4.6',
  pandas: '3.0.2'
};
const EMPTY_SOURCES: ReadonlyMap<string, string> = new Map();

/*
 * Schemas.
 */

const sourcesSchema = v.record(v.string(), v.string());

/** Creates a Node-only provider. Scientific types stay absent until an imported package needs them. */
export function createScientificPythonTypes(fetchFile: typeof fetch) {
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
    state.sources ??= readSources();
    return state.sources;
  };
}

/*
 * Helpers.
 */

/** @sideEffect Reads and verifies the vendored type data before expanding it. */
async function readSources(): Promise<ReadonlyMap<string, string>> {
  const bytes = await readFile(PACK_URL);
  if (createHash('sha256').update(bytes).digest('hex') !== PACK_SHA256) {
    throw new Error('The Python type pack does not match its pinned SHA-256.');
  }
  const raw: unknown = JSON.parse(gunzipSync(bytes).toString('utf8'));
  const parsed = v.safeParse(sourcesSchema, raw);
  if (!parsed.success) {
    throw new Error('The Python type pack has an invalid source table.');
  }
  return new Map(Object.entries(parsed.output));
}
