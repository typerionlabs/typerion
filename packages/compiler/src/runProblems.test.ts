import {expect, it} from 'vite-plus/test';

import {checkStopsPublish, checkStopsRun} from '#/runProblems.ts';

/*
 * Tests.
 */

it.each([
  {language: 'TypeScript', code: 'ts2322', severity: 'error', isStopping: true},
  {language: 'TypeScript', code: 'package-untyped', severity: 'warning', isStopping: false},
  {language: 'TypeScript', code: 'ts6133', severity: 'unused', isStopping: false},
  {language: 'Python', code: 'ty-invalid-assignment', severity: 'error', isStopping: false},
  {language: 'Python', code: 'py-unshared', severity: 'error', isStopping: true},
  {language: 'Lua', code: 'lua-param-type-mismatch', severity: 'error', isStopping: false},
  {language: 'Lua', code: 'lua-generic-constraint-mismatch', severity: 'error', isStopping: false},
  {language: 'Lua', code: 'lua-syntax-error', severity: 'error', isStopping: false},
  {language: 'Lua', code: 'luarocks-provider', severity: 'error', isStopping: true},
  {language: 'R', code: 'r-unshared', severity: 'error', isStopping: true},
  {language: 'R', code: 'typescript-cell-code-import', severity: 'error', isStopping: false},
  {language: 'SQL', code: 'sql-unknown-table', severity: 'error', isStopping: true},
  {language: 'prose', code: 'missing-note', severity: 'error', isStopping: false},
  {language: 'prose', code: 'duplicate-note', severity: 'error', isStopping: false},
  {language: 'prose', code: 'missing-source', severity: 'error', isStopping: false},
  {language: 'prose', code: 'invalid-reference', severity: 'error', isStopping: false},
  {language: 'prose', code: 'formula-unreadable', severity: 'error', isStopping: false},
  {language: 'prose', code: 'ts2304', severity: 'error', isStopping: true}
] as const)('$language $code stops execution: $isStopping', ({code, severity, isStopping}) => {
  expect(checkStopsRun({code, severity})).toBe(isStopping);
});

it.each([
  {code: 'lua-syntax-error', isStopping: true},
  {code: 'luarocks-provider', isStopping: true},
  {code: 'ts2322', isStopping: true},
  {code: 'ty-invalid-assignment', isStopping: true},
  {code: 'formula-unreadable', isStopping: true}
] as const)('$code error stops a publish: $isStopping', ({code, isStopping}) => {
  expect(checkStopsPublish({code, severity: 'error'})).toBe(isStopping);
});

it.each(['lua-assign-type-mismatch', 'lua-param-type-mismatch', 'lua-undefined-global'])(
  'the editor and a publish both let a Lua %s finding through',
  code => {
    expect([checkStopsRun({code, severity: 'error'}), checkStopsPublish({code, severity: 'error'})]).toEqual([
      false,
      false
    ]);
  }
);
