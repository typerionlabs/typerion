import {describe, expect, test} from 'vite-plus/test';

import {computeCellModuleSource, listCellImports, planRerun} from '#/sandbox/cellModules.ts';

/*
 * Constants.
 */

const BODY_PRELUDE_URL = 'blob:body';

const PRELUDE_URL_BY_MODULE: ReadonlyMap<string, string> = new Map([
  ['typerion:signal', 'blob:signal'],
  ['typerion:input', 'blob:input']
]);

const MODULE_URL_BY_CELL: ReadonlyMap<string, string> = new Map([
  ['circle', 'blob:circle'],
  ['config', 'blob:config']
]);

/*
 * Tests.
 */

describe('computeCellModuleSource', () => {
  test('points each import at what the runtime holds, each built-in module at its own, and leaves strings and lines alone', () => {
    const javascript = [
      "import {radius} from 'cell:circle';",
      "import {signal} from 'typerion:signal';",
      "import {slider} from 'typerion:input';",
      'const text = "import \'cell:circle\'";',
      "export const config = await import('cell:config');"
    ].join('\n');

    expect(compute(javascript)).toBe(
      [
        'import {radius} from "blob:circle";',
        'import {signal} from "blob:signal";',
        'import {slider} from "blob:input";',
        'const text = "import \'cell:circle\'";',
        'export const config = await import("blob:config");',
        'import {console} from "blob:body";',
        '//# sourceURL=cell:area'
      ].join('\n')
    );
  });

  test.each([
    ["import {view} from 'typerion:view';", "`typerion:view` isn't in this runtime yet"],
    ["import _ from 'lodash';", "This runtime loads no packages yet, so `lodash` can't load."],
    ["import {x} from 'cell:missing';", "`cell:missing` hasn't run"]
  ])('says why it can not resolve %s', (javascript, message) => {
    expect(() => compute(javascript)).toThrow(message);
  });
});

describe('listCellImports', () => {
  test('lists each imported cell once, in source order', () => {
    const javascript =
      "import {a} from 'cell:config';\nimport 'typerion:signal';\nimport {b} from 'cell:circle';\nexport {c} from 'cell:config';";

    expect(listCellImports(javascript)).toEqual(['config', 'circle']);
  });
});

describe('planRerun', () => {
  const cells = [
    {name: 'source', cellImports: []},
    {name: 'doubled', cellImports: ['source']},
    {name: 'quadrupled', cellImports: ['doubled']},
    {name: 'unrelated', cellImports: ['source']},
    {name: 'unread', cellImports: undefined}
  ];

  test('follows a change down through every cell that imports a changed one, and no further', () => {
    const plan = planRerun(cells, new Map([['doubled', 'change']]), () => true);

    expect([[...plan.toRun], [...plan.stale]]).toEqual([['doubled', 'quadrupled'], []]);
  });

  test('leaves a cell off screen that a tick reached stale, with what imports it', () => {
    const plan = planRerun(cells, new Map([['source', 'tick']]), cellName => cellName === 'doubled');

    expect([[...plan.toRun], [...plan.stale]]).toEqual([['source', 'unrelated'], ['doubled']]);
  });
});

/*
 * Helpers.
 */

function compute(javascript: string): string {
  return computeCellModuleSource({
    cellName: 'area',
    javascript,
    bodyPreludeUrl: BODY_PRELUDE_URL,
    preludeUrlByModule: PRELUDE_URL_BY_MODULE,
    moduleUrlByCell: MODULE_URL_BY_CELL,
    console: 'runtime'
  });
}
