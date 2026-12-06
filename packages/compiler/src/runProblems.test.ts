import {expect, it} from 'vite-plus/test';

import {checkStopsRun} from '#/runProblems.ts';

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
