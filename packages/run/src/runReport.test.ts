import type {Problem} from '@typerionlabs/compiler/check';
import {describe, expect, it} from 'vite-plus/test';

import type {RunEvent} from '#/runEvents.ts';
import {computeProblemsReport, computeRunReport, formatRunReport} from '#/runReport.ts';

/*
 * Constants.
 */

const CELLS = [
  {name: 'load', language: 'ts'},
  {name: 'fail', language: 'ts'},
  {name: 'after', language: 'ts'},
  {name: 'slow', language: 'py'}
] as const;

const EVENTS: readonly RunEvent[] = [
  {type: 'cell-log', name: 'load', entries: [{level: 'log', text: 'one'}], omitted: 2},
  {type: 'cell-log', name: 'load', entries: [{level: 'warn', text: 'two'}], omitted: 1},
  {
    type: 'cell-finished',
    name: 'load',
    durationMs: 12.6,
    exports: [{name: 'rows', preview: '3 rows'}],
    display: 'table'
  },
  {
    type: 'cell-failed',
    name: 'fail',
    durationMs: 4.2,
    error: 'SyntaxError: bad JSON\n    at parse',
    package: null
  },
  {type: 'cell-skipped', name: 'after', blockedBy: 'fail'}
];

const WARNING: Problem = {
  cell: 'load',
  line: 1,
  column: 1,
  severity: 'warning',
  message: "Couldn't fetch the types of 'd3'.",
  language: 'ts',
  code: 'package-unreachable'
};

/*
 * Tests.
 */

describe('computeRunReport', () => {
  const report = computeRunReport({
    notebook: 'n.typerion.md',
    problems: [],
    cells: CELLS,
    events: EVENTS,
    durationMs: 40,
    isTimedOut: true,
    refusedHosts: []
  });

  it('reports each cell by its last outcome, with its logs gathered across batches', () => {
    expect(report.cells.map(cell => [cell.name, cell.status])).toEqual([
      ['load', 'finished'],
      ['fail', 'failed'],
      ['after', 'skipped'],
      ['slow', 'timed-out']
    ]);
    expect(report.cells[0]).toMatchObject({
      durationMs: 13,
      logs: [
        {level: 'log', text: 'one'},
        {level: 'warn', text: 'two'}
      ],
      logsOmitted: 3,
      values: [{name: 'rows', preview: '3 rows'}],
      display: 'table'
    });
    expect(report.cells[2]?.blockedBy).toBe('fail');
    expect(report.ok).toBe(false);
  });

  it('names the package a failed cell is missing, and none for a cell whose runtime named none', () => {
    const missing = computeRunReport({
      notebook: 'n.typerion.md',
      problems: [],
      cells: [CELLS[0], CELLS[1], CELLS[3]],
      events: [
        ...EVENTS.slice(0, 4),
        {
          type: 'cell-failed',
          name: 'slow',
          durationMs: 9,
          error: "ModuleNotFoundError: No module named 'sklearn'",
          package: {ecosystem: 'python', name: 'sklearn'}
        }
      ],
      durationMs: 20,
      isTimedOut: false,
      refusedHosts: []
    });
    expect(missing.cells.map(cell => [cell.name, cell.missingPackage])).toEqual([
      ['load', null],
      ['fail', null],
      ['slow', {ecosystem: 'python', name: 'sklearn'}]
    ]);
  });

  it('calls a cell the run never reached not run, when time is left', () => {
    const untimed = computeRunReport({
      notebook: 'n.typerion.md',
      problems: [],
      cells: CELLS,
      events: [],
      durationMs: 1,
      isTimedOut: false,
      refusedHosts: []
    });
    expect(untimed.cells.map(cell => cell.status)).toEqual(['not-run', 'not-run', 'not-run', 'not-run']);
  });

  it('fails a run whose cells all finished when something threw outside a cell', () => {
    const uncaught = computeRunReport({
      notebook: 'n.typerion.md',
      problems: [],
      cells: [CELLS[0]],
      events: [...EVENTS.slice(0, 3), {type: 'uncaught', error: 'TypeError: x is undefined'}],
      durationMs: 1,
      isTimedOut: false,
      refusedHosts: []
    });
    expect(uncaught).toMatchObject({ok: false, uncaught: ['TypeError: x is undefined']});
  });

  it('passes a run whose cells all finished despite a warning', () => {
    const warned = computeRunReport({
      notebook: 'n.typerion.md',
      problems: [WARNING],
      cells: [CELLS[0]],
      events: EVENTS.slice(0, 3),
      durationMs: 1,
      isTimedOut: false,
      refusedHosts: []
    });
    expect(warned.ok).toBe(true);
  });
});

describe('formatRunReport', () => {
  it('prints a line a cell, each error by its first line, each refused host, then how many finished', () => {
    const report = computeRunReport({
      notebook: 'n.typerion.md',
      problems: [WARNING],
      cells: CELLS,
      events: EVENTS,
      durationMs: 40,
      isTimedOut: false,
      refusedHosts: [
        {host: 'nas.tail1234.ts.net', reason: 'local-address'},
        {host: 'data.example', reason: 'unresolved'}
      ]
    });
    expect(formatRunReport(report)).toBe(
      [
        "load:1:1 warning Couldn't fetch the types of 'd3'.",
        '1 problem in n.typerion.md.',
        'load finished in 13 ms',
        'fail failed: SyntaxError: bad JSON',
        "after skipped, since fail didn't finish",
        "slow didn't run",
        'refused requests to nas.tail1234.ts.net: it is on this machine or its network',
        "refused requests to data.example: its name didn't resolve, so the run couldn't check it",
        '1 of 4 cells finished in n.typerion.md.'
      ].join('\n')
    );
  });

  it('prints a notebook that ran nothing as the check prints it', () => {
    const error: Problem = {...WARNING, severity: 'error', message: 'Bad.'};
    expect(formatRunReport(computeProblemsReport('n.typerion.md', [error]))).toBe(
      ['load:1:1 error Bad.', '1 problem in n.typerion.md.', 'Nothing ran.'].join('\n')
    );
  });
});
