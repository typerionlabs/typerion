import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';

import {readNotebookFile} from '@typerionlabs/format';
import type {PythonDistribution} from '@typerionlabs/python';
import {beforeAll, describe, expect, it, vi} from 'vite-plus/test';

import {checkNotebook} from '#/checkNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import {loadCompileTools} from '#/node.ts';
import {createScientificPythonTypes, SCIENTIFIC_TYPES_URL} from '#/scientificPythonTypes.ts';
import type {PythonPackageCheck} from '#/types/python.ts';

/*
 * Constants.
 */

const CATALOG: PythonDistribution = {
  lock: {},
  packages: new Map(
    [
      {name: 'numpy', version: '2.4.6'},
      {name: 'pandas', version: '3.0.2'}
    ].map(
      pin =>
        [
          pin.name,
          {...pin, sha256: 'a'.repeat(64), imports: [pin.name], depends: [], fileName: `${pin.name}.whl`}
        ] as const
    )
  ),
  modules: new Set(['numpy', 'pandas'])
};

vi.mock('@typerionlabs/python/distribution', () => ({
  readPyodideDistribution: async () => CATALOG
}));

const PANDAS_PACKAGES = {
  sources: new Map(),
  environment: undefined,
  runEnvironment: undefined,
  unimportedRoots: [],
  closureSha256: undefined,
  lockAdditions: {},
  packageFailures: [],
  problems: []
} satisfies PythonPackageCheck;

const SOURCE = `---
typerion: 1
---
\`\`\`py {#frame}
import pandas as pd
frame = pd.DataFrame({"value": [1, 2]})
frame.head()
\`\`\`

\`\`\`py {#array}
import numpy as np
np.zeros((2, 2), dtype=np.float64)
\`\`\`

\`\`\`py {#function}
import pandas as pd
pd.to_datetime("2025-01-01")
\`\`\`
`;

/** `SOURCE` with a pandas, a NumPy and a pandas function call that the package types reject. */
const INVALID = SOURCE.replace('frame.head()', 'frame.no_such_dataframe_method()')
  .replace('dtype=np.float64', 'dtype=123')
  .replace('pd.to_datetime', 'pd.to_datetim');

/** Valid pandas idioms that a publish once refused while the editor called them clean. */
const IDIOMS = `---
typerion: 1
---
\`\`\`py {#idioms}
import pandas as pd
frame = pd.DataFrame({"year": [1, 2, 3], "ppm": [1.0, 2.5, 2.0], "group": ["a", "b", "a"]})
peak = frame.loc[frame["ppm"].idxmax()]
low = frame.loc[frame["ppm"].idxmin(), "year"]
series = frame["ppm"]
series_peak = series.loc[series.idxmax()]
masked = frame.loc[frame["ppm"] > 1.5, "year"]
totals = frame.groupby("group").agg(total=("ppm", "sum"), count=("year", "count"))
group_peaks = frame.loc[frame.groupby("group")["ppm"].idxmax()]
merged = frame.merge(totals, left_on="group", right_index=True)
pivot = frame.pivot_table(index="group", values="ppm", aggfunc="mean")
doubled = frame.apply(lambda row: row["ppm"] * row["year"], axis=1)
rounded = round(frame["ppm"].iloc[0])
\`\`\`
`;

/** Python values a text cell shows, some of which the checker can type only with the pack. */
const TEXT_VALUES = `---
typerion: 1
---
\`\`\`py {#keeling}
import json
import numpy as np
import pandas as pd
frame = pd.DataFrame({"ppm": [315.98, 427.35]})
rise_pct = round((frame["ppm"].iloc[-1] / frame["ppm"].iloc[0] - 1) * 100)
rounded = round(np.float64(2.5))
scalar = np.float64(2.5)
parsed = json.loads("1")
missing = None
__all__ = ["rise_pct", "rounded", "scalar", "parsed", "missing"]
\`\`\`

\`\`\`ts {#helpers}
export const describe = (value: number) => value.toFixed(1);
\`\`\`

<!-- cell lifetime -->
A rise of \${cell.keeling.rise_pct} percent, \${cell.keeling.rounded}, \${cell.keeling.scalar}, \${cell.keeling.parsed} and \${cell.keeling.missing}.
`;

/*
 * Tests.
 */

describe('scientific Python package types', () => {
  const tools: {standard?: CompileTools; scientific?: CompileTools} = {};
  beforeAll(async () => {
    tools.standard = await loadCompileTools({fetch: refuseFetch});
    tools.scientific = await loadCompileTools({fetch: refuseFetch, pythonPackageTypes: 'scientific'});
  });

  it('checks changed pandas and NumPy calls only when opted in', async () => {
    expect((await check(tools.standard!, INVALID)).problems).toEqual([]);
    const checked = await check(tools.scientific!, INVALID);
    expect(checked.problems).toMatchObject([
      {cell: 'frame', line: 3, language: 'py', severity: 'error'},
      {cell: 'array', line: 2, language: 'py', severity: 'error'},
      {cell: 'function', line: 2, language: 'py', severity: 'error'}
    ]);
  });

  it('retires pandas and NumPy diagnostics after a fix', async () => {
    expect((await check(tools.scientific!, INVALID)).problems).toHaveLength(3);
    expect((await check(tools.scientific!, SOURCE)).problems).toEqual([]);
  });

  it('shows Python values in a text cell whether or not the checker knows their types', async () => {
    for (const checked of [
      await check(tools.standard!, TEXT_VALUES),
      await check(tools.scientific!, TEXT_VALUES)
    ]) {
      expect(checked.problems).toEqual([]);
    }
    const unshowable = TEXT_VALUES.replace('and ${cell.keeling.missing}', 'and ${cell.helpers.describe}');
    expect((await check(tools.standard!, unshowable)).problems).toMatchObject([
      {
        cell: 'lifetime',
        severity: 'error',
        message: expect.stringContaining("type '(value: number) => string'")
      }
    ]);
  });

  it('accepts common pandas indexing, grouping and joining idioms', async () => {
    expect((await check(tools.scientific!, IDIOMS)).problems).toEqual([]);
  });

  it('reads a pack its server already expanded, and refuses one that differs', async () => {
    const packed = new Uint8Array(await readFile(SCIENTIFIC_TYPES_URL));
    const expanded = new Uint8Array(gunzipSync(packed));
    const {notebook} = readNotebookFile(SOURCE);
    if (notebook === undefined) {
      throw new Error('The scientific fixture must parse.');
    }
    const read = (bytes: Uint8Array<ArrayBuffer>) =>
      createScientificPythonTypes(refuseFetch, async () => bytes)(notebook, PANDAS_PACKAGES);
    expect((await read(expanded)).get('pandas-stubs/core/series.pyi')).toContain('def idxmax(');
    expanded[expanded.length - 2] = 0x20;
    await expect(read(expanded)).rejects.toThrow('pinned SHA-256');
  });
});

/*
 * Helpers.
 */

async function check(tools: CompileTools, source: string) {
  return checkNotebook(
    tools,
    source,
    async () => ({kind: 'missing'}),
    async () => ({kind: 'skipped'})
  );
}

function refuseFetch(): Promise<Response> {
  return Promise.reject(new Error('A scientific type check fetched a runtime wheel.'));
}
