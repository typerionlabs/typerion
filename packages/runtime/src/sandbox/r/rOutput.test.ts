import {describe, expect, test} from 'vite-plus/test';

import {readPrintedEntries, readRunOutcome} from '#/sandbox/r/rOutput.ts';

/*
 * Tests.
 */

describe('readRunOutcome', () => {
  test("reads a run's error, or its shared values, with what only R can use by its class", () => {
    expect(readRunOutcome(list({error: strings('Error: no')}))).toEqual({error: 'Error: no'});
    expect(
      readRunOutcome(
        list({
          shared: list({
            total: list({t: strings('num'), v: {type: 'double', values: [2]}}),
            fit: list({t: strings('r')})
          }),
          classes: list({total: strings('numeric'), fit: strings('lm')})
        })
      )
    ).toEqual({exports: {total: 2}, code: {fit: 'lm'}});
  });
});

describe('readPrintedEntries', () => {
  test('logs standard output, and tells warnings from messages on standard error', () => {
    expect(
      readPrintedEntries([
        {type: 'stdout', data: '[1] 2'},
        {type: 'stderr', data: 'hello'},
        {type: 'stderr', data: 'Warning: careful'},
        {type: 'prompt', data: '> '},
        {type: 'stdout', data: 3}
      ])
    ).toEqual([
      {level: 'log', text: '[1] 2'},
      {level: 'info', text: 'hello'},
      {level: 'warn', text: 'Warning: careful'}
    ]);
  });
});

/*
 * Helpers.
 */

function list(members: Readonly<Record<string, unknown>>): {
  readonly type: string;
  readonly names: string[];
  readonly values: unknown[];
} {
  return {type: 'list', names: Object.keys(members), values: Object.values(members)};
}

function strings(...values: string[]): {readonly type: string; readonly values: string[]} {
  return {type: 'character', values};
}
