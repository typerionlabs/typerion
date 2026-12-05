import {buildNotebook} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeConstantsModuleSource, createLibraryResolver, writeConstantsPythonStub} from '#/bindings.ts';
import {readConstantsSet} from '#/catalog.ts';

/*
 * Constants.
 */

const PHYSICS = readConstantsSet('constants', 'physics');
if (PHYSICS === undefined) {
  throw new Error('The physics constants set is missing.');
}
const physics = PHYSICS;

/*
 * Tests.
 */

describe('library bindings', () => {
  it('resolves only exact published specifiers', async () => {
    const resolve = createLibraryResolver();
    expect(await resolve('typerion:constants/physics')).toMatchObject({kind: 'found'});
    expect(await resolve('typerion:examples/stars')).toMatchObject({kind: 'notebook'});
    for (const specifier of [
      'typerion:examples/stars/light',
      'typerion:Examples/stars',
      'typerion:examples/chart-types',
      'typerion:physics/missing',
      'typerion:constants/physics/extra',
      'typerion:/constants/physics',
      'constants/physics',
      'typerion:constants/Physics'
    ]) {
      expect(await resolve(specifier)).toEqual({kind: 'missing'});
    }
  });

  it('checks a real imported constant as its exact numeric value', async () => {
    const tools = await loadCompileTools();
    const source =
      "import {STANDARD_GRAVITY} from 'typerion:constants/physics';\nexport const acceleration: 9.80665 = STANDARD_GRAVITY;\n";
    const result = await buildNotebook(tools, readNotebook(source), createLibraryResolver());
    expect(result.problems).toEqual([]);

    const wrong = readNotebook(
      "import {STANDARD_GRAVITY} from 'typerion:constants/physics';\nexport const acceleration: string = STANDARD_GRAVITY;\n"
    );
    const checked = await buildNotebook(tools, wrong, createLibraryResolver());
    expect(checked.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({kind: 'cell', cell: 'physics', code: 'ts2322', severity: 'error'})
      ])
    );
  });

  it('keeps documentation from injecting exports into an executed module', async () => {
    const constant = {
      ...physics.constants[0],
      name: 'SAFE',
      value: 1.25,
      unit: '1',
      source: 'source */\nexport const INJECTED = 2;',
      description: 'Meaning """\nINJECTED: str\n\\ end'
    };
    const values = await runConstantsModule([constant]);
    expect(values.SAFE).toBe(1.25);
    expect(Object.hasOwn(values, 'INJECTED')).toBe(false);
  });

  it('preserves negative zero when the emitted module executes', async () => {
    const values = await runConstantsModule([
      {
        ...physics.constants[0]!,
        name: 'ZERO',
        value: -0,
        unit: '1',
        source: 'source',
        description: 'A signed zero.'
      }
    ]);
    expect(Object.is(values.ZERO, -0)).toBe(true);
  });

  it('rejects unsafe identifiers and non-finite values in both writers', () => {
    const constant = {
      ...physics.constants[0]!,
      name: 'SAFE',
      value: 1,
      unit: '1',
      source: 'source',
      description: 'Value.'
    };
    for (const invalid of [
      {...constant, name: 'SAFE\nINJECTED: str'},
      {...constant, value: Number.POSITIVE_INFINITY},
      {...constant, value: Number.NaN}
    ]) {
      expect(() => computeConstantsModuleSource([invalid])).toThrow();
      expect(() => writeConstantsPythonStub({...physics, constants: [invalid]})).toThrow();
    }
  });
});

/*
 * Helpers.
 */

function readNotebook(source: string) {
  const result = readNotebookFile(`---\ntyperion: 1\n---\n\n\`\`\`ts {#physics}\n${source}\n\`\`\`\n`);
  if (result.notebook === undefined) {
    throw new Error(`Could not read notebook: ${result.problems[0]?.code}`);
  }
  return result.notebook;
}

async function runConstantsModule(constants: Parameters<typeof computeConstantsModuleSource>[0]) {
  const tools = await loadCompileTools();
  const result = await buildNotebook(
    tools,
    readNotebook(computeConstantsModuleSource(constants)),
    createLibraryResolver()
  );
  expect(result.problems).toEqual([]);
  const source = result.built?.javascriptByCell.get('physics');
  if (source === undefined) {
    throw new Error('The compiler did not emit the constants module.');
  }
  return import(`data:text/javascript,${encodeURIComponent(source)}`);
}
