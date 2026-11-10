import {afterAll, describe, expect, test} from 'vite-plus/test';

import {disposers, readExport, startRuntime} from '#/runtimeHost.fixture.ts';
import {readPrintedEntries, readRunOutcome} from '#/sandbox/r/rOutput.ts';

/*
 * Constants.
 */

/** Long enough to start the real R worker from its checked runtime files. */
const R_EXPORT_TIMEOUT_MS = 120_000;

/*
 * Tests.
 */

afterAll(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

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

  test.each(['shared', 'R-only'] as const)(
    'R export names preserve an own __proto__ entry for %s values',
    kind => {
      const exportName = '__proto__';
      const value =
        kind === 'shared'
          ? list({t: strings('num'), v: {type: 'double', values: [42]}})
          : list({t: strings('r')});
      const outcome = readRunOutcome(
        list({
          shared: list({
            [exportName]: value,
            ordinary: list({t: strings('num'), v: {type: 'double', values: [7]}})
          }),
          classes: list({[exportName]: strings('function')})
        })
      );
      if ('error' in outcome) {
        throw new Error(outcome.error);
      }
      const record = kind === 'shared' ? outcome.exports : outcome.code;
      expect(Object.hasOwn(record, exportName)).toBe(true);
      expect(record[exportName]).toBe(kind === 'shared' ? 42 : 'function');
      expect(outcome.exports.ordinary).toBe(7);
    }
  );

  test(
    'R export names reach genuine TypeScript and R consumers without dropping __proto__',
    async () => {
      const runtime = startRuntime();
      const runId = runtime.host.run([
        {name: 'origin', language: 'r', source: "#' @export\n`__proto__` <- list(answer = 42)"},
        {
          name: 'consumer',
          javascript: "import {__proto__ as value} from 'cell:origin'; export const result = value.answer;"
        },
        {name: 'functions', language: 'r', source: "#' @export\n`__proto__` <- function() 7L"},
        {name: 'rpeer', language: 'r', source: "#' @export\nresult <- cell.functions::`__proto__`()"}
      ]);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      for (const name of ['origin', 'functions']) {
        const origin = runtime.messages.find(
          message => message.type === 'cell-finished' && message.runId === runId && message.name === name
        );
        expect(origin).toMatchObject({
          exports: expect.arrayContaining([{name: '__proto__', preview: expect.any(String)}])
        });
      }
      for (const [name, result] of [
        ['consumer', '42'],
        ['rpeer', '7']
      ] as const) {
        const finished = runtime.messages.find(
          message => message.type === 'cell-finished' && message.runId === runId && message.name === name
        );
        if (finished === undefined) {
          throw new Error(`The native ${name} consumer did not finish.`);
        }
        expect(readExport(finished, name, 'result')).toBe(result);
      }
    },
    R_EXPORT_TIMEOUT_MS
  );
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
