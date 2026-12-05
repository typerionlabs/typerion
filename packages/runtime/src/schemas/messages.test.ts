import * as v from 'valibot';
import {describe, expect, test, vi} from 'vite-plus/test';

import {displayFrameMessageSchema} from '#/schemas/displayMessages.ts';
import {MAX_CHART_MARKS, MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {
  chartLimitsMessageSchema,
  hostMessageSchema,
  MAX_CHECKED_R_PACKAGES,
  MAX_DROP_CELLS,
  MAX_R_NAME_LENGTH,
  MAX_CELL_TEXT_LENGTH,
  MAX_ERROR_LENGTH,
  MAX_CELL_TEXT_VALUES,
  RUNTIME_CHANNEL,
  runtimeEnvelopeSchema,
  runtimeMessageSchema
} from '#/schemas/messages.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';

/*
 * Tests.
 */

describe('drop-cells messages', () => {
  test.each([undefined, 'cell', [undefined], [12], [''], ['x'.repeat(MAX_TEXT_LENGTH + 1)]])(
    'rejects malformed names %j',
    names => {
      expect(v.is(hostMessageSchema, {channel: RUNTIME_CHANNEL, type: 'drop-cells', names})).toBe(false);
    }
  );

  test('refuses a flooding list before reading any name', () => {
    const names = Array.from({length: MAX_DROP_CELLS + 1}, () => 'cell');
    Object.defineProperty(names, 0, {
      get: () => {
        throw new Error('Names must not be read.');
      }
    });

    expect(v.is(hostMessageSchema, {channel: RUNTIME_CHANNEL, type: 'drop-cells', names})).toBe(false);
  });

  test('accepts empty and duplicate names within the bound', () => {
    for (const names of [[], ['cell', 'cell'], Array.from({length: MAX_DROP_CELLS}, () => 'cell')]) {
      expect(v.is(hostMessageSchema, {channel: RUNTIME_CHANNEL, type: 'drop-cells', names})).toBe(true);
    }
  });
});

describe('preload-engine messages', () => {
  test('accepts only a supported engine and a valid owning run ID', () => {
    const message = {channel: RUNTIME_CHANNEL, type: 'preload-engine', runId: 3, language: 'python'};
    expect(v.is(hostMessageSchema, message)).toBe(true);
    for (const runId of [undefined, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '3']) {
      expect(v.is(hostMessageSchema, {...message, runId})).toBe(false);
    }
    expect(v.is(hostMessageSchema, {...message, source: 'print(1)'})).toBe(false);
    expect(v.is(hostMessageSchema, {...message, packages: []})).toBe(false);
    expect(v.is(hostMessageSchema, {...message, channel: 'other'})).toBe(false);
    expect(v.is(hostMessageSchema, {...message, language: 'lua'})).toBe(true);
    for (const language of [undefined, 'r', 'sql', 'typescript']) {
      expect(v.is(hostMessageSchema, {...message, language})).toBe(false);
    }
  });
});

describe.each(['remount-views', 'start-cells'])('%s messages', type => {
  const message = {
    channel: RUNTIME_CHANNEL,
    type,
    runId: 3,
    cellGenerations: [{name: 'view', generation: 2}]
  };

  test('requires a strict owning manifest and unique target incarnations', () => {
    expect(v.is(hostMessageSchema, message)).toBe(true);
    expect(v.is(hostMessageSchema, {...message, cellGenerations: []})).toBe(true);
    expect(v.is(hostMessageSchema, {...message, runId: undefined})).toBe(false);
    expect(v.is(hostMessageSchema, {...message, runId: -1})).toBe(false);
    expect(v.is(hostMessageSchema, {...message, cells: []})).toBe(false);
    expect(v.is(hostMessageSchema, {...message, cellGenerations: [{name: 'view'}]})).toBe(false);
    expect(
      v.is(hostMessageSchema, {
        ...message,
        cellGenerations: [{name: 'view', generation: 2, javascript: 'untrusted'}]
      })
    ).toBe(false);
    expect(
      v.is(hostMessageSchema, {
        ...message,
        cellGenerations: [
          {name: 'view', generation: 2},
          {name: 'view', generation: 3}
        ]
      })
    ).toBe(false);
  });

  test('reuses the cell-count boundary before traversing target incarnations', () => {
    const entries = Array.from({length: MAX_DROP_CELLS + 1});
    Object.defineProperty(entries, 0, {
      get: () => {
        throw new Error('Target incarnations must not be read.');
      }
    });
    expect(v.is(hostMessageSchema, {...message, cellGenerations: entries})).toBe(false);
    expect(
      v.is(hostMessageSchema, {
        ...message,
        cellGenerations: [{name: 'x'.repeat(MAX_TEXT_LENGTH + 1), generation: 0}]
      })
    ).toBe(false);
  });
});

describe('initial lazy cells', () => {
  const message = {
    channel: RUNTIME_CHANNEL,
    type: 'run',
    runId: 0,
    cellGenerations: [{name: 'deferred', generation: 0}],
    cells: [{name: 'deferred', javascript: 'export const answer = 7;'}],
    files: {},
    moduleUrlByPackage: {}
  };

  test('holds only named cells in the complete manifest while omission and an empty list run normally', () => {
    expect(v.is(hostMessageSchema, message)).toBe(true);
    expect(v.is(hostMessageSchema, {...message, heldCells: []})).toBe(true);
    expect(v.is(hostMessageSchema, {...message, heldCells: ['deferred']})).toBe(true);
    for (const heldCells of [null, {}, ['missing'], [''], [undefined], [3]]) {
      expect(v.is(hostMessageSchema, {...message, heldCells})).toBe(false);
    }
  });

  test('execution is omitted, empty or a bounded subset of the complete manifest', () => {
    expect(v.safeParse(hostMessageSchema, {...message, execute: []}).success).toBe(true);
    expect(v.safeParse(hostMessageSchema, {...message, execute: ['deferred']}).success).toBe(true);
    for (const execute of [null, {}, ['missing'], [''], [undefined], [3]]) {
      expect(v.safeParse(hostMessageSchema, {...message, execute}).success).toBe(false);
    }
    const execute = Array.from({length: MAX_DROP_CELLS + 1}, () => 'deferred');
    Object.defineProperty(execute, 0, {
      get() {
        throw new Error('An over-cap execution request read its first entry.');
      }
    });
    expect(v.safeParse(hostMessageSchema, {...message, execute}).success).toBe(false);
  });

  test('a non-executable owner carries metadata but can never smuggle in a body', () => {
    const owner = {
      name: 'deferred',
      kind: 'held',
      viewShell: {html: '<p>Prior drawing</p>', css: ''}
    };
    expect(v.safeParse(hostMessageSchema, {...message, cells: [owner]}).success).toBe(true);
    for (const body of [
      {javascript: ''},
      {source: 'answer = 7'},
      {language: 'python', source: 'answer = 7'},
      {language: 'sql', javascript: ''}
    ]) {
      expect(v.safeParse(hostMessageSchema, {...message, cells: [{...owner, ...body}]}).success).toBe(false);
    }
    expect(v.safeParse(hostMessageSchema, {...message, cells: [{name: 'deferred'}]}).success).toBe(false);
  });

  test('refuses an over-cap hold before reading its first name', () => {
    const heldCells = Array.from({length: MAX_DROP_CELLS + 1}, () => 'deferred');
    Object.defineProperty(heldCells, 0, {
      get() {
        throw new Error('An over-cap hold read its first entry.');
      }
    });
    expect(v.is(hostMessageSchema, {...message, heldCells})).toBe(false);
  });

  test('keeps compiled TypeScript and SQL view shells equally strict', () => {
    const cell = {
      name: 'deferred',
      javascript: 'export const answer = 7;',
      viewShell: {html: '<p>answer</p>', css: 'p { color: red; }'}
    };
    for (const compiled of [cell, {...cell, language: 'sql'}]) {
      expect(v.is(hostMessageSchema, {...message, cells: [compiled]})).toBe(true);
      expect(
        v.is(hostMessageSchema, {
          ...message,
          cells: [{...compiled, viewShell: {...compiled.viewShell, extra: true}}]
        })
      ).toBe(false);
    }
  });
});

describe('table-match messages', () => {
  test('bounds a pruned match as strictly as a host match', () => {
    const message = {
      channel: RUNTIME_CHANNEL,
      type: 'table-match',
      name: 'table',
      match: {search: '', filters: [], includeRowIds: ['kept'], exceptRowIds: []},
      droppedCount: 1,
      revision: 2
    };
    expect(v.is(runtimeMessageSchema, message)).toBe(true);
    expect(
      v.is(runtimeMessageSchema, {
        ...message,
        match: {...message.match, includeRowIds: Array.from({length: 10_001}, String)}
      })
    ).toBe(false);
    expect(v.is(runtimeMessageSchema, {...message, droppedCount: -1})).toBe(false);
    expect(v.is(runtimeMessageSchema, {...message, revision: 0.5})).toBe(false);
  });
});

describe('R package check messages', () => {
  const names = Array.from({length: MAX_CHECKED_R_PACKAGES}, (_, at) => `pkg${at}`);
  const question = {channel: RUNTIME_CHANNEL, type: 'check-r-packages', requestId: 0, names};
  const answer = {
    channel: RUNTIME_CHANNEL,
    type: 'r-packages-checked',
    requestId: 0,
    answer: {outcome: 'checked', missing: names}
  };

  test('hold up to the cap of package names, and no name a package could not have', () => {
    expect(v.is(hostMessageSchema, question)).toBe(true);
    expect(v.is(runtimeMessageSchema, answer)).toBe(true);
    expect(v.is(runtimeMessageSchema, {...answer, answer: {outcome: 'unchecked'}})).toBe(true);
    expect(v.is(hostMessageSchema, {...question, names: [...names, 'pkgextra']})).toBe(false);
    expect(v.is(hostMessageSchema, {...question, names: []})).toBe(false);
    expect(v.is(hostMessageSchema, {...question, names: ['../evil']})).toBe(false);
    expect(
      v.is(runtimeMessageSchema, {...answer, answer: {outcome: 'checked', missing: [...names, 'pkgextra']}})
    ).toBe(false);
    expect(v.is(runtimeMessageSchema, {...answer, answer: {outcome: 'checked', missing: ['../evil']}})).toBe(
      false
    );
  });

  test('refuse a key neither shape has', () => {
    expect(v.is(hostMessageSchema, {...question, source: 'library(glue)'})).toBe(false);
    expect(v.is(runtimeMessageSchema, {...answer, answer: {outcome: 'unchecked', missing: []}})).toBe(false);
  });
});

describe('control checkpoint messages', () => {
  test('validates the same canonical state on run input and finished output', () => {
    const saved = {kind: 'toggle', id: 0, label: 'Pinned', exportName: 'flag', value: true};
    const run = {
      channel: RUNTIME_CHANNEL,
      type: 'run',
      runId: 0,
      files: {},
      moduleUrlByPackage: {},
      cellGenerations: [{name: 'panel', generation: 0}],
      cells: [{name: 'panel', javascript: '', restoreControls: [saved]}]
    };
    const finished = {
      channel: RUNTIME_CHANNEL,
      type: 'cell-finished',
      runId: 0,
      name: 'panel',
      durationMs: 0,
      exports: [],
      controls: [],
      controlState: [saved]
    };

    expect(v.is(hostMessageSchema, run)).toBe(true);
    expect(v.is(runtimeMessageSchema, finished)).toBe(true);
    expect(
      v.is(hostMessageSchema, {
        ...run,
        cells: [{...run.cells[0], restoreControls: [{...saved, value: 'wrong'}]}]
      })
    ).toBe(false);
    expect(v.is(runtimeMessageSchema, {...finished, controlState: [{...saved, value: 'wrong'}]})).toBe(false);
  });
});

describe('runtime transport envelopes', () => {
  test('requires an originating generation for async cell events without changing semantic events', () => {
    const event = {channel: RUNTIME_CHANNEL, type: 'cell-log', name: 'old', entries: [], omitted: 0};

    expect(v.is(runtimeMessageSchema, event)).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event, generation: 0})).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event})).toBe(false);
    expect(v.is(runtimeEnvelopeSchema, event)).toBe(false);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event, generation: -1})).toBe(false);
    const ready = {channel: RUNTIME_CHANNEL, type: 'ready'};
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event: ready})).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event: ready, generation: 0})).toBe(false);
  });

  test('requires a private bounded scheduler snapshot only on completion and accepts run zero', () => {
    const event = {channel: RUNTIME_CHANNEL, type: 'run-finished', runId: 0};
    const completion = {currentRunId: 0, queued: [{runId: 0, names: ['held']}]};
    const envelope = {channel: RUNTIME_CHANNEL, event, completion};
    expect(v.is(runtimeEnvelopeSchema, envelope)).toBe(true);
    expect(v.is(runtimeMessageSchema, event)).toBe(true);
    expect(v.is(runtimeMessageSchema, {...event, completion})).toBe(false);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event})).toBe(false);
    expect(v.is(runtimeEnvelopeSchema, {...envelope, completion: {queued: []}})).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {...envelope, completion: {...completion, extra: true}})).toBe(false);
    expect(v.is(runtimeEnvelopeSchema, {...envelope, completion: {...completion, currentRunId: -1}})).toBe(
      false
    );
    expect(
      v.is(runtimeEnvelopeSchema, {
        ...envelope,
        completion: {queued: [completion.queued[0], completion.queued[0]]}
      })
    ).toBe(false);
    expect(v.is(runtimeEnvelopeSchema, {...envelope, event: {channel: RUNTIME_CHANNEL, type: 'ready'}})).toBe(
      false
    );
  });

  test('keeps separately bounded queued manifests when their combined names exceed one manifest', () => {
    const names = Array.from({length: MAX_DROP_CELLS / 2 + 1}, (_, index) => `queued-${index}`);
    expect(
      v.is(runtimeEnvelopeSchema, {
        channel: RUNTIME_CHANNEL,
        event: {channel: RUNTIME_CHANNEL, type: 'run-finished', runId: 3},
        completion: {
          currentRunId: 3,
          queued: [
            {runId: 1, names},
            {runId: 2, names}
          ]
        }
      })
    ).toBe(true);
  });

  test('bounds cell generations before reading entries and requires exact run-cell membership', () => {
    const entries = Array.from({length: MAX_DROP_CELLS + 1}, (_, generation) => ({
      name: String(generation),
      generation
    }));
    Object.defineProperty(entries, 0, {
      get: () => {
        throw new Error('Incarnation entries were read.');
      }
    });
    const run = {
      channel: RUNTIME_CHANNEL,
      type: 'run',
      runId: 0,
      files: {},
      moduleUrlByPackage: {},
      cells: [{name: '__proto__', javascript: ''}]
    };

    expect(v.is(hostMessageSchema, {...run, cellGenerations: entries})).toBe(false);
    expect(v.is(hostMessageSchema, {...run, cellGenerations: [{name: '__proto__', generation: 0}]})).toBe(
      true
    );
    expect(v.is(hostMessageSchema, {...run, cellGenerations: [{name: 'other', generation: 0}]})).toBe(false);
    expect(v.is(hostMessageSchema, {...run, cellGenerations: []})).toBe(false);
  });
});

test('export column answers reject oversized lists before reading entries and cap their names', () => {
  const answer = (columns: unknown): unknown => ({
    channel: RUNTIME_CHANNEL,
    type: 'export-columns-read',
    requestId: 1,
    columns
  });
  const flooded = Array.from({length: MAX_TABLE_COLUMNS + 1}, () => 'column');
  Object.defineProperty(flooded, 0, {
    get: () => {
      throw new Error('A flooded column list must not be read.');
    }
  });
  expect(v.is(runtimeMessageSchema, answer(flooded))).toBe(false);
  expect(v.is(runtimeMessageSchema, answer(['x'.repeat(MAX_TEXT_LENGTH + 1)]))).toBe(false);
});

describe('value inspection messages', () => {
  const inspect = (path: unknown): unknown => ({
    channel: RUNTIME_CHANNEL,
    type: 'inspect-value',
    requestId: 1,
    cellName: 'weather',
    exportName: 'forecast',
    path
  });
  const inspected = (level: unknown): unknown => ({
    channel: RUNTIME_CHANNEL,
    type: 'value-inspected',
    requestId: 1,
    level
  });

  test('ask by a bounded path of whole indices, refusing a forged one before reading it', () => {
    const forged = Array.from({length: 101}, () => 0);
    Object.defineProperty(forged, 0, {
      get: () => {
        throw new Error('A forged path must not be read.');
      }
    });

    expect(v.is(hostMessageSchema, inspect([0, 3]))).toBe(true);
    expect([[-1], [0.5], ['0'], forged].map(path => v.is(hostMessageSchema, inspect(path)))).toEqual([
      false,
      false,
      false,
      false
    ]);
  });

  test('answer with at most a level of entries, counting at least what they send', () => {
    const entry = {label: 'city', preview: '"Seattle"'};
    const children = (entries: unknown, totalCount: number): unknown => ({
      outcome: 'children',
      entries,
      totalCount
    });

    expect(v.is(runtimeMessageSchema, inspected(children([entry], 2)))).toBe(true);
    expect(v.is(runtimeMessageSchema, inspected({outcome: 'gone'}))).toBe(true);
    expect(v.is(runtimeMessageSchema, inspected(undefined))).toBe(false);
    expect(
      [
        children(
          Array.from({length: 101}, () => entry),
          101
        ),
        children([entry], 0),
        children([{...entry, isExpandable: false}], 1),
        children([{...entry, html: '<b>'}], 1)
      ].map(level => v.is(runtimeMessageSchema, inspected(level)))
    ).toEqual([false, false, false, false]);
  });
});

describe('R questions', () => {
  const ask = (question: unknown) => ({
    channel: RUNTIME_CHANNEL,
    type: 'ask-r',
    requestId: 0,
    cellName: 'cell',
    question
  });

  test('hold a name, a namespaced name and a `$` chain, which R looks up without calling anything', () => {
    for (const name of ['x', 'stats::rnorm', 'cell.fetch_users::users', 'df$age$years']) {
      expect(v.is(hostMessageSchema, ask({kind: 'hover', name}))).toBe(true);
    }
    expect(v.is(hostMessageSchema, ask({kind: 'complete', token: 'df$', call: 'summary'}))).toBe(true);
  });

  test('refuse anything R would have to run or parse past a name', () => {
    const refused = ['f()', 'x[[1]]', '`a b`', 'x <- 1', 'x\ny', 'x'.repeat(MAX_R_NAME_LENGTH + 1)];
    for (const name of refused) {
      expect(v.is(hostMessageSchema, ask({kind: 'hover', name}))).toBe(false);
      expect(v.is(hostMessageSchema, ask({kind: 'complete', token: name}))).toBe(false);
    }
  });
});

describe('uncaught messages', () => {
  const uncaught = {channel: RUNTIME_CHANNEL, type: 'uncaught', error: 'Boom'};

  test('hold an error alone, or with a cause a host words in its own terms', () => {
    expect(v.is(runtimeMessageSchema, uncaught)).toBe(true);
    expect(v.is(runtimeMessageSchema, {...uncaught, cause: 'unreadable-host-message'})).toBe(true);
  });

  test('refuse a cause no host knows', () => {
    expect(v.is(runtimeMessageSchema, {...uncaught, cause: 'unknown'})).toBe(false);
  });
});

describe('cell-failed package metadata', () => {
  const failure = {
    channel: RUNTIME_CHANNEL,
    type: 'cell-failed',
    runId: 1,
    name: 'consumer',
    durationMs: 0,
    error: 'A package could not load.'
  };

  test('admits package identity independently of a reloadable failure cause', () => {
    const causeOnly = {...failure, cause: 'package-load'};
    expect(v.safeParse(runtimeMessageSchema, causeOnly)).toMatchObject({
      success: true,
      output: causeOnly
    });
    for (const ecosystem of ['npm', 'python', 'cran']) {
      const packageOnly = {...failure, package: {ecosystem, name: 'provider'}};
      expect(v.safeParse(runtimeMessageSchema, packageOnly)).toMatchObject({
        success: true,
        output: packageOnly
      });
    }
    const both = {...causeOnly, package: {ecosystem: 'npm', name: '@scope/provider'}};
    expect(v.safeParse(runtimeMessageSchema, both)).toMatchObject({success: true, output: both});
  });

  test('refuses unsupported causes, provider identities and unknown metadata fields', () => {
    for (const metadata of [
      {cause: 'network'},
      {package: {ecosystem: 'pypi', name: 'provider'}},
      {package: {ecosystem: 'python'}},
      {package: {ecosystem: 'npm', name: 12}},
      {package: {ecosystem: 'cran', name: 'provider', version: '1'}},
      {cause: 'package-load', details: 'unexpected'}
    ]) {
      expect(v.is(runtimeMessageSchema, {...failure, ...metadata})).toBe(false);
    }
  });
});

describe('cell-text messages', () => {
  test('holds ordered prose without applying the short-label cap', () => {
    const values = ['', '<literal> & prose', 'x'.repeat(MAX_TEXT_LENGTH + 1)];
    const event = {channel: RUNTIME_CHANNEL, type: 'cell-text', name: 'prose', values};
    const parsed = v.safeParse(runtimeMessageSchema, event);

    expect(parsed.success && parsed.output).toEqual(event);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event, generation: 2})).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event})).toBe(false);
  });

  test.each([undefined, 'prose', [12], [null], [undefined], [{text: 'prose'}]])(
    'rejects malformed text values %j',
    values => {
      expect(
        v.is(runtimeMessageSchema, {
          channel: RUNTIME_CHANNEL,
          type: 'cell-text',
          name: 'prose',
          values
        })
      ).toBe(false);
    }
  );

  test('refuses excess counts before reading any entry', () => {
    const values = Array.from({length: MAX_CELL_TEXT_VALUES + 1}, () => '');
    Object.defineProperty(values, 0, {
      get: () => {
        throw new Error('Text entries must not be read.');
      }
    });

    expect(
      v.is(runtimeMessageSchema, {
        channel: RUNTIME_CHANNEL,
        type: 'cell-text',
        name: 'prose',
        values
      })
    ).toBe(false);
  });

  test.each([12, 'x'.repeat(MAX_CELL_TEXT_LENGTH + 1)])(
    'refuses an invalid prefix without traversing the remaining values',
    first => {
      const values = [first, 'unread'];
      Object.defineProperty(values, 1, {
        get: () => {
          throw new Error('The refused suffix must not be read.');
        }
      });

      expect(
        v.is(runtimeMessageSchema, {
          channel: RUNTIME_CHANNEL,
          type: 'cell-text',
          name: 'prose',
          values
        })
      ).toBe(false);
    }
  );

  test('applies the aggregate budget across values and accepts its exact boundary', () => {
    const message = {channel: RUNTIME_CHANNEL, type: 'cell-text', name: 'prose'};
    const first = 'x'.repeat(MAX_CELL_TEXT_LENGTH - 1);

    expect(v.is(runtimeMessageSchema, {...message, values: [first, 'y']})).toBe(true);
    expect(v.is(runtimeMessageSchema, {...message, values: [first, 'yz']})).toBe(false);
    expect(
      v.is(runtimeMessageSchema, {
        ...message,
        values: Array.from({length: MAX_CELL_TEXT_VALUES}, () => '')
      })
    ).toBe(true);
  });
});

describe('chart redraw coordinate pairs', () => {
  const request = {
    channel: RUNTIME_CHANNEL,
    type: 'redraw-chart',
    requestId: 0,
    cellName: 'figure',
    generation: 0,
    chartId: 1,
    limits: {x: [1, 2], y: [1, 2]}
  };
  const axis = {kind: 'continuous', domain: [1, 2], range: [0, 10], scale: 'linear'};
  const redraw = {
    kind: 'svg',
    markup: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    chartId: 1,
    marks: [{x: 1, y: 2, lines: ['Value: 3']}],
    zoom: {
      box: {left: 0, top: 0, width: 10, height: 10},
      isZoomed: false,
      x: axis,
      y: axis
    }
  };
  const reply = {
    channel: RUNTIME_CHANNEL,
    generation: 0,
    event: {
      channel: RUNTIME_CHANNEL,
      type: 'chart-redrawn',
      requestId: 0,
      name: 'figure',
      chartId: 1,
      redraw
    }
  };

  test('admits only fresh, valid marks or a marks error on a redraw', () => {
    const {marks, ...unannotated} = redraw;
    const accepts = (value: unknown) =>
      v.is(runtimeEnvelopeSchema, {...reply, event: {...reply.event, redraw: value}});

    expect(accepts({...unannotated, marks})).toBe(true);
    expect(accepts({...unannotated, marks: []})).toBe(true);
    expect(accepts({...unannotated, marksError: 'Marks unavailable.'})).toBe(true);
    expect(accepts(unannotated)).toBe(false);
    expect(accepts({...redraw, marksError: 'Marks unavailable.'})).toBe(false);
    expect(accepts({...unannotated, marks: [{x: Number.NaN, y: 2, lines: []}]})).toBe(false);
    expect(
      accepts({
        ...unannotated,
        marks: Array.from({length: MAX_CHART_MARKS + 1}, () => ({x: 0, y: 0, lines: []}))
      })
    ).toBe(false);
  });

  test('admits only strict limits requests and matching redraw answers', () => {
    const limits = {
      channel: RUNTIME_CHANNEL,
      type: 'chart-limits',
      requestId: 1,
      chartId: 1,
      limits: {x: [2, 1]}
    };
    const answer = {
      channel: RUNTIME_CHANNEL,
      type: 'show-chart-redraw',
      requestId: 1,
      chartId: 1
    };
    expect(v.is(chartLimitsMessageSchema, limits)).toBe(true);
    expect(v.is(chartLimitsMessageSchema, {...limits, limits: undefined})).toBe(true);
    expect(v.is(chartLimitsMessageSchema, {...limits, requestId: -1})).toBe(false);
    expect(v.is(chartLimitsMessageSchema, {...limits, chartId: 0})).toBe(false);
    expect(v.is(chartLimitsMessageSchema, {...limits, limits: {x: [1, 1]}})).toBe(false);
    expect(v.is(chartLimitsMessageSchema, {...limits, limits: {x: [1, Infinity]}})).toBe(false);
    expect(v.is(chartLimitsMessageSchema, {...limits, extra: true})).toBe(false);
    expect(v.is(displayFrameMessageSchema, answer)).toBe(true);
    expect(v.is(displayFrameMessageSchema, {...answer, redraw})).toBe(true);
    expect(v.is(displayFrameMessageSchema, {...answer, error: 'Real failure'})).toBe(true);
    expect(v.is(displayFrameMessageSchema, {...answer, redraw, error: 'Failure'})).toBe(false);
    expect(v.is(displayFrameMessageSchema, {...answer, redraw: {...redraw, chartId: 2}})).toBe(false);
    expect(v.is(displayFrameMessageSchema, {...answer, error: 'x'.repeat(MAX_ERROR_LENGTH + 1)})).toBe(false);
    expect(v.is(displayFrameMessageSchema, {...answer, extra: true})).toBe(false);
  });

  test.each(['x', 'y'])('rejects a third %s request coordinate', channel => {
    expect(v.safeParse(hostMessageSchema, request).success).toBe(true);
    const malformed = {
      ...request,
      limits: {...request.limits, [channel]: [1, 2, 3]}
    };
    expect(v.safeParse(hostMessageSchema, malformed).success).toBe(false);
  });

  test.each([
    ['x', 'domain'],
    ['x', 'range'],
    ['y', 'domain'],
    ['y', 'range']
  ])('rejects a third %s %s reply coordinate', (channel, coordinate) => {
    expect(v.safeParse(runtimeEnvelopeSchema, reply).success).toBe(true);
    const malformed = {
      ...reply,
      event: {
        ...reply.event,
        redraw: {
          ...redraw,
          zoom: {...redraw.zoom, [channel]: {...axis, [coordinate]: [1, 2, 3]}}
        }
      }
    };
    expect(v.safeParse(runtimeEnvelopeSchema, malformed).success).toBe(false);
  });
});

describe('run messages with package stores', () => {
  const message = {
    channel: RUNTIME_CHANNEL,
    type: 'run',
    runId: 0,
    cellGenerations: [],
    cells: [],
    files: {},
    moduleUrlByPackage: {}
  };

  test('parse without the field, and refuse a store that is not a base address', () => {
    expect(v.is(hostMessageSchema, message)).toBe(true);
    expect(v.is(hostMessageSchema, {...message, packageStores: {}})).toBe(true);
    expect(v.is(hostMessageSchema, {...message, packageStores: {r: 'https://store.example.test/r'}})).toBe(
      true
    );
    expect(v.is(hostMessageSchema, {...message, packageStores: {r: 'http://store.example.test'}})).toBe(
      false
    );
    expect(v.is(hostMessageSchema, {...message, packageStores: {python: 'https://store.example.test'}})).toBe(
      false
    );
  });
});

describe('cell-package-cost messages', () => {
  const cost = {
    channel: RUNTIME_CHANNEL,
    type: 'cell-package-cost',
    name: 'heavy',
    ecosystem: 'cran',
    packages: ['dplyr', 'vctrs'],
    bytes: 7_200_000
  };

  test('carry the packages a run brought and its whole bytes, inside an envelope naming the incarnation', () => {
    expect(v.is(runtimeMessageSchema, cost)).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event: cost, generation: 0})).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event: cost})).toBe(false);
    for (const forged of [
      {...cost, packages: []},
      {...cost, packages: ['../dplyr']},
      {...cost, bytes: -1},
      {...cost, bytes: 1.5},
      {...cost, extra: true}
    ]) {
      expect(v.is(runtimeMessageSchema, forged)).toBe(false);
    }
  });
});

describe('runtime files messages', () => {
  test('a runtime asks for runtime files and reports a fallback outside any cell or run', () => {
    const request = {channel: RUNTIME_CHANNEL, type: 'request-runtime-files'};
    const fallback = {
      channel: RUNTIME_CHANNEL,
      type: 'runtime-file-fallback',
      key: 'webr/R.wasm',
      reason: 'HTTP 404'
    };

    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event: request})).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event: fallback})).toBe(true);
    expect(v.is(runtimeEnvelopeSchema, {channel: RUNTIME_CHANNEL, event: {...fallback, key: 7}})).toBe(false);
  });

  test("the host's answer carries a port or none, and nothing else in its place", () => {
    const {port1, port2} = new MessageChannel();
    const answer = {channel: RUNTIME_CHANNEL, type: 'runtime-files'};

    expect(v.is(hostMessageSchema, answer)).toBe(true);
    expect(v.is(hostMessageSchema, {...answer, port: port1})).toBe(true);
    expect(v.is(hostMessageSchema, {...answer, port: 'http://runtime.example'})).toBe(false);
    port1.close();
    port2.close();
  });
});

describe('messages in a runtime with no MessagePort', () => {
  test('load, and take no port, where a server has no MessagePort of its own', async () => {
    const ownPort = globalThis.MessagePort;
    Reflect.deleteProperty(globalThis, 'MessagePort');
    vi.resetModules();
    try {
      const messages = await import('#/schemas/messages.ts');
      const answer = {channel: messages.RUNTIME_CHANNEL, type: 'runtime-files'};

      expect(v.is(messages.hostMessageSchema, answer)).toBe(true);
      expect(v.is(messages.hostMessageSchema, {...answer, port: {}})).toBe(false);
    } finally {
      globalThis.MessagePort = ownPort;
      vi.resetModules();
    }
  });
});
