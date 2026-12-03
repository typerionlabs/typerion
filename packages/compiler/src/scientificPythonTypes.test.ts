import type {PythonDistribution} from '@typerionlabs/python';
import {beforeAll, describe, expect, it, vi} from 'vite-plus/test';

import {checkNotebook} from '#/checkNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import {loadCompileTools} from '#/node.ts';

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

/*
 * Tests.
 */

describe('scientific Python package types', () => {
  const tools: {standard?: CompileTools; scientific?: CompileTools} = {};
  beforeAll(async () => {
    tools.standard = await loadCompileTools({fetch: refuseFetch});
    tools.scientific = await loadCompileTools({fetch: refuseFetch, pythonPackageTypes: 'scientific'});
  });

  it('checks changed pandas and NumPy calls only when opted in, and retires their diagnostics after a fix', async () => {
    const invalid = SOURCE.replace('frame.head()', 'frame.no_such_dataframe_method()')
      .replace('dtype=np.float64', 'dtype=123')
      .replace('pd.to_datetime', 'pd.to_datetim');
    expect((await check(tools.standard!, invalid)).problems).toEqual([]);

    expect((await check(tools.scientific!, SOURCE)).problems).toEqual([]);
    const checked = await check(tools.scientific!, invalid);
    expect(checked.problems).toMatchObject([
      {cell: 'frame', line: 3, language: 'py', severity: 'error'},
      {cell: 'array', line: 2, language: 'py', severity: 'error'},
      {cell: 'function', line: 2, language: 'py', severity: 'error'}
    ]);
    expect((await check(tools.scientific!, SOURCE)).problems).toEqual([]);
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
