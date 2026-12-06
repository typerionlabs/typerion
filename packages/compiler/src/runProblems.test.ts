import {expect, it} from 'vite-plus/test';

import {checkIsShownAsError, checkStopsPublish, checkStopsRun} from '#/runProblems.ts';

/*
 * Types.
 */

type Row = {
  readonly language: string;
  readonly finding: string;
  readonly code: string;
  readonly kind?: 'notebook';
  readonly stopsRun: boolean;
  readonly stopsPublish: boolean;
};

/*
 * Constants.
 */

/** The whole rule, every finding class by language, as the editor and the publish build both read it. */
const RULE: readonly Row[] = [
  {language: 'TypeScript', finding: 'type finding', code: 'ts2322', stopsRun: false, stopsPublish: true},
  {language: 'TypeScript', finding: 'excess property', code: 'ts2353', stopsRun: false, stopsPublish: true},
  {language: 'TypeScript', finding: 'unknown import', code: 'ts18046', stopsRun: false, stopsPublish: true},
  {language: 'TypeScript', finding: 'unknown name', code: 'ts2552', stopsRun: false, stopsPublish: true},
  {language: 'TypeScript', finding: 'syntax error', code: 'ts1109', stopsRun: true, stopsPublish: true},
  {language: 'TypeScript', finding: 'missing cell', code: 'ts2307', stopsRun: true, stopsPublish: true},
  {language: 'TypeScript', finding: 'unshared name', code: 'ts2459', stopsRun: true, stopsPublish: true},
  {language: 'TypeScript', finding: 'no such name', code: 'ts2305', stopsRun: true, stopsPublish: true},
  {
    language: 'TypeScript',
    finding: 'cell below',
    code: 'import-from-below',
    stopsRun: true,
    stopsPublish: true
  },
  {
    language: 'TypeScript',
    finding: 'notebook problem',
    code: 'ts2322',
    kind: 'notebook',
    stopsRun: true,
    stopsPublish: true
  },
  {
    language: 'Python',
    finding: 'type finding',
    code: 'ty-invalid-assignment',
    stopsRun: false,
    stopsPublish: false
  },
  {
    language: 'Python',
    finding: 'type finding',
    code: 'ty-invalid-argument-type',
    stopsRun: false,
    stopsPublish: false
  },
  {
    language: 'Python',
    finding: 'syntax error',
    code: 'ty-invalid-syntax',
    stopsRun: false,
    stopsPublish: true
  },
  {language: 'Python', finding: 'unshared name', code: 'py-unshared', stopsRun: true, stopsPublish: true},
  {
    language: 'Lua',
    finding: 'type finding',
    code: 'lua-param-type-mismatch',
    stopsRun: false,
    stopsPublish: false
  },
  {
    language: 'Lua',
    finding: 'type finding',
    code: 'lua-generic-constraint-mismatch',
    stopsRun: false,
    stopsPublish: false
  },
  {language: 'Lua', finding: 'syntax error', code: 'lua-syntax-error', stopsRun: false, stopsPublish: true},
  {
    language: 'Lua',
    finding: 'package problem',
    code: 'luarocks-provider',
    stopsRun: true,
    stopsPublish: true
  },
  {language: 'R', finding: 'unshared name', code: 'r-unshared', stopsRun: true, stopsPublish: true},
  {
    language: 'R',
    finding: 'code import',
    code: 'typescript-cell-code-import',
    stopsRun: false,
    stopsPublish: true
  },
  {language: 'SQL', finding: 'SQL problem', code: 'sql-unknown-table', stopsRun: true, stopsPublish: true},
  {language: 'SQL', finding: 'SQL problem', code: 'sql-table', stopsRun: true, stopsPublish: true},
  {
    language: 'data',
    finding: 'value that does not fit',
    code: 'data-misfit',
    stopsRun: true,
    stopsPublish: true
  },
  {
    language: 'text',
    finding: 'formula that will not draw',
    code: 'formula-unreadable',
    stopsRun: false,
    stopsPublish: true
  },
  {language: 'text', finding: 'live value type finding', code: 'ts2339', stopsRun: false, stopsPublish: true},
  {
    language: 'text',
    finding: 'live value naming no cell',
    code: 'text-reference',
    stopsRun: true,
    stopsPublish: true
  },
  {language: 'text', finding: 'missing note', code: 'missing-note', stopsRun: false, stopsPublish: true},
  {language: 'text', finding: 'missing source', code: 'missing-source', stopsRun: false, stopsPublish: true}
];

/*
 * Tests.
 */

it.each(RULE)(
  '$language $finding ($code): stops a run $stopsRun, stops a publish $stopsPublish',
  ({code, kind, stopsRun, stopsPublish}) => {
    const problem = {severity: 'error', code, kind} as const;
    expect([checkStopsRun(problem), checkStopsPublish(problem)]).toEqual([stopsRun, stopsPublish]);
  }
);

it.each(['warning', 'info', 'unused'] as const)('a %s stops neither a run nor a publish', severity => {
  expect([checkStopsRun({severity, code: 'ts2322'}), checkStopsPublish({severity, code: 'ts2322'})]).toEqual([
    false,
    false
  ]);
});

it.each([
  {code: 'ts2322', isShownAsError: true},
  {code: 'ts1109', isShownAsError: true},
  {code: 'ty-invalid-assignment', isShownAsError: false},
  {code: 'lua-param-type-mismatch', isShownAsError: false},
  {code: 'formula-unreadable', isShownAsError: false}
])('the editor shows $code as an error: $isShownAsError', ({code, isShownAsError}) => {
  expect(checkIsShownAsError({severity: 'error', code})).toBe(isShownAsError);
});
