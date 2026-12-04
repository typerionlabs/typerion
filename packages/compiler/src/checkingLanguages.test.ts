import {expect, it} from 'vite-plus/test';

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';

/*
 * Tests.
 */

it('locates public value exports without renaming their locals, parameters or function bodies', () => {
  const source = [
    'const privateName = 1;',
    'export {privateName as publicName};',
    'export function measure(input: number) { const hidden = input; return hidden; }'
  ].join('\n');
  const aliasFrom = source.indexOf('publicName');
  const functionFrom = source.indexOf('measure');
  expect(CHECKING_LANGUAGES.ts.readRenameExports(source)).toEqual([
    {name: 'publicName', from: aliasFrom, to: aliasFrom + 'publicName'.length},
    {name: 'measure', from: functionFrom, to: functionFrom + 'measure'.length}
  ]);
});
