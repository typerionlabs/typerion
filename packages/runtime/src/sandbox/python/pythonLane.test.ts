import {afterEach, describe, expect, inject, test} from 'vite-plus/test';

import {
  disposers,
  readCellResult,
  readExport,
  readFixture,
  runAndWait,
  runFixture,
  startRuntime
} from '#/runtimeHost.fixture.ts';
import type {CellResult} from '#/runtimeHost.fixture.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/** Long enough for a fresh frame to download Pyodide from its CDN and start it. */
const PYODIDE_TEST_TIMEOUT_MS = 90_000;

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

// Each test downloads Pyodide from jsDelivr, so these need the network.
describe('Python cells, with Pyodide live from its CDN', () => {
  test(
    'read a public URL with urllib, requests, pandas and pyfetch',
    async () => {
      const runtime = startRuntime();
      const url = `${inject('beaconOrigin')}/stars.csv`;
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [
        {
          name: 'with-urllib',
          language: 'python',
          source: `import urllib.request\nwith urllib.request.urlopen(${JSON.stringify(url)}) as response:\n    text = response.read().decode()\n__all__ = ['text']\n`
        },
        {
          name: 'with-requests',
          language: 'python',
          source: `import requests\ntext = requests.get(${JSON.stringify(url)}).text\n__all__ = ['text']\n`
        },
        {
          name: 'with-pandas',
          language: 'python',
          source: `import pandas\ntext = pandas.read_csv(${JSON.stringify(url)}).to_csv(index=False)\n__all__ = ['text']\n`
        },
        {
          name: 'with-pyfetch',
          language: 'python',
          source: `from pyodide.http import pyfetch\nresponse = await pyfetch(${JSON.stringify(url)})\ntext = await response.string()\n__all__ = ['text']\n`
        }
      ]);
      const results = runtime.messages.slice(boundary).flatMap(message => readCellResult(message) ?? []);

      expect(results.map(result => [result.name, result.type === 'cell-failed' ? result.error : ''])).toEqual(
        [
          ['with-urllib', ''],
          ['with-requests', ''],
          ['with-pandas', ''],
          ['with-pyfetch', '']
        ]
      );
      expect(results.map(result => readExport(result, result.name, 'text'))).toEqual(
        Array.from({length: 4}, () => '"name,peak\\nsun,500\\n"')
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'read a URL in a later cell that names no address and imports nothing that reads one',
    async () => {
      const runtime = startRuntime();
      const url = `${inject('beaconOrigin')}/stars.csv`;
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [
        {
          name: 'reader',
          language: 'python',
          source: `import pandas\naddress = ${JSON.stringify(url)}\ndef read_peak(where):\n    return int(pandas.read_csv(where)['peak'][0])\n__all__ = ['address', 'read_peak']\n`
        },
        {
          name: 'later',
          language: 'python',
          source: `from cell.reader import address, read_peak\npeak = read_peak(address)\n__all__ = ['peak']\n`
        }
      ]);
      const later = runtime.messages
        .slice(boundary)
        .find(message => readCellResult(message)?.name === 'later');

      expect(later === undefined ? undefined : readExport(later, 'later', 'peak')).toBe('500');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "keep an author's own stub of a URL read through a later cell's run",
    async () => {
      const runtime = startRuntime();
      const url = `${inject('beaconOrigin')}/stars.csv`;
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [
        {
          name: 'stub',
          language: 'python',
          source: `import urllib.request\nurllib.request.urlopen = lambda *args, **options: 'stubbed'\n`
        },
        {
          name: 'reads-url',
          language: 'python',
          source: `import urllib.request\nanswer = urllib.request.urlopen(${JSON.stringify(url)})\n__all__ = ['answer']\n`
        }
      ]);
      const read = runtime.messages
        .slice(boundary)
        .find(message => readCellResult(message)?.name === 'reads-url');

      expect(read === undefined ? undefined : readExport(read, 'reads-url', 'answer')).toBe('"stubbed"');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "fail with the browser's own error, for now, when a URL's host doesn't let pages read it",
    async () => {
      const runtime = startRuntime();
      const url = JSON.stringify(`${inject('beaconOrigin')}/private-stars.csv`);
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [
        {
          name: 'private-urllib',
          language: 'python',
          source: `import urllib.request\nurllib.request.urlopen(${url})\n`
        },
        {name: 'private-requests', language: 'python', source: `import requests\nrequests.get(${url})\n`}
      ]);
      const results = runtime.messages.slice(boundary).flatMap(message => readCellResult(message) ?? []);

      // Each browser words the failure its own way, so only what Pyodide raises is pinned. `pyfetch`
      // isn't here: in WebKit a fetch with no response never settles, which these routes don't share.
      expect(results.map(result => [result.name, result.type === 'cell-failed' ? result.error : ''])).toEqual(
        [
          ['private-urllib', expect.stringContaining('pyodide.ffi.JsException')],
          ['private-requests', expect.stringContaining('pyodide.ffi.JsException')]
        ]
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'read a TypeScript signal, share their own names, and run again with the cells below when it changes',
    async () => {
      const runtime = startRuntime();
      const results = await runFixture(runtime, 'python');

      expect(results.map(result => [result.name, result.type])).toEqual([
        ['source', 'cell-finished'],
        ['scaled-up', 'cell-finished'],
        ['reader', 'cell-finished'],
        ['bump', 'cell-finished']
      ]);
      const [, scaledUp, reader] = results;
      expect(readExports(scaledUp)).toEqual([
        ['doubled', '4'],
        ['label', '"4 m"'],
        ['missing', 'true']
      ]);
      expect(readExport(reader, 'reader', 'message')).toBe('"4 m from 4"');
      const rerun = await runtime.waitFor(
        message => readExport(message, 'reader', 'message') === '"10 m from 10"'
      );
      expect(rerun.type).toBe('cell-finished');
      expect(
        runtime.messages.flatMap(message => (message.type === 'cell-log' ? message.entries : []))
      ).toEqual([
        {level: 'log', text: 'scaled 4'},
        {level: 'log', text: 'scaled 10'}
      ]);

      await runAndWait(
        runtime,
        readFixture('python').filter(cell => cell.name === 'scaled-up')
      );
      const dropped = runtime.messages.findLast(message => readCellResult(message)?.name === 'scaled-up');
      expect(readError(dropped === undefined ? undefined : readCellResult(dropped))).toBe(
        [
          'Traceback (most recent call last):',
          '  File "cell:scaled-up", line 1, in <module>',
          '    from cell.source import count, unit, tags',
          "ModuleNotFoundError: No module named 'cell.source'"
        ].join('\n')
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "fail with their own lines alone, and say why a name they import isn't there",
    async () => {
      const results = await runFixture(startRuntime(), 'python-errors');
      const byName = new Map(results.map(result => [result.name, result]));

      expect(readError(byName.get('boom'))).toBe(
        [
          'Traceback (most recent call last):',
          '  File "cell:boom", line 6, in <module>',
          '    result = divide(0)',
          '  File "cell:boom", line 4, in divide',
          '    return value / by',
          '           ~~~~~~^~~~',
          'ZeroDivisionError: division by zero'
        ].join('\n')
      );
      expect(readError(byName.get('uses-helper'))).toBe(
        [
          'Traceback (most recent call last):',
          '  File "cell:uses-helper", line 3, in <module>',
          '    result = divide(1, 0)',
          '  File "cell:helpers", line 2, in divide',
          '    return top / bottom',
          '           ~~~~^~~~~~~~',
          'ZeroDivisionError: division by zero'
        ].join('\n')
      );
      expect(readError(byName.get('all-string'))).toBe(
        "__all__ must be a list of names, such as ['total'], and it is 'a'."
      );
      expect(byName.get('reads-boom')).toMatchObject({type: 'cell-skipped', blockedBy: 'boom'});
      expect(readError(byName.get('wants-function'))).toContain(
        "cell.source's describe is a function, which only TypeScript cells can import."
      );
      expect(readError(byName.get('wants-unshared'))).toContain(
        'cell.source shares value. Export a name from that cell to share it.'
      );
      expect(readError(byName.get('lists-missing'))).toBe(
        "__all__ lists nowhere, which this cell doesn't define."
      );
      expect(readError(byName.get('typo'))).toMatch(
        /^File "cell:typo", line 1\n[^]*\nSyntaxError: '\(' was never closed$/
      );
      expect(readExport(byName.get('still-runs') ?? results[0], 'still-runs', 'message')).toBe(
        '"still runs"'
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'report native missing package names without guessing from other import failures',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'dynamic',
          language: 'python',
          source: "import importlib\nimportlib.import_module('package_that_does_not_exist_anywhere')"
        },
        {
          name: 'unlocked',
          language: 'python',
          source: 'import package_that_is_not_locked'
        },
        {
          name: 'missing-symbol',
          language: 'python',
          source: 'from json import symbol_that_does_not_exist'
        },
        {
          name: 'nameless',
          language: 'python',
          source: 'raise ModuleNotFoundError("No module named fabricated")'
        },
        {
          name: 'missing-cell',
          language: 'python',
          source: "import importlib\nimportlib.import_module('cell.missing')"
        },
        {
          name: 'missing-typerion',
          language: 'python',
          source: "import importlib\nimportlib.import_module('typerion.missing')"
        }
      ]);

      const results = new Map(
        runtime.messages.flatMap(message =>
          message.type === 'cell-failed' ? [[message.name, message] as const] : []
        )
      );
      expect(results.get('dynamic')).toMatchObject({
        type: 'cell-failed',
        package: {ecosystem: 'python', name: 'package_that_does_not_exist_anywhere'}
      });
      expect(results.get('unlocked')).toMatchObject({
        type: 'cell-failed',
        package: {ecosystem: 'python', name: 'package_that_is_not_locked'}
      });
      for (const [name, diagnostic] of [
        ['missing-symbol', 'ImportError'],
        ['nameless', 'ModuleNotFoundError'],
        ['missing-cell', 'ModuleNotFoundError'],
        ['missing-typerion', 'ModuleNotFoundError']
      ] as const) {
        const result = results.get(name);
        expect(result?.error).toContain(diagnostic);
        expect(result).not.toHaveProperty('package');
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'keeps a native error and its file chooser when optional package identity is oversized',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'oversized',
          language: 'python',
          source: `import typerion.input as ui
chosen = ui.file(accept=['.csv'], label='Data')
raise ModuleNotFoundError('optional metadata', name='m' * ${MAX_TEXT_LENGTH + 1})`
        }
      ]);

      const result = runtime.messages.find(
        message => message.type === 'cell-failed' && message.name === 'oversized'
      );
      expect(result).toMatchObject({
        type: 'cell-failed',
        controls: [expect.objectContaining({kind: 'file', label: 'Data'})]
      });
      expect(readError(result === undefined ? undefined : readCellResult(result))).toContain(
        'ModuleNotFoundError'
      );
      expect(result).not.toHaveProperty('package');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'hold up only the cells that read them, and say what to do when Python runs out of memory',
    async () => {
      const results = await runFixture(startRuntime(), 'python-lanes');
      const order = results.map(result => result.name);
      const byName = new Map(results.map(result => [result.name, result]));

      expect(order.indexOf('fast')).toBeLessThan(order.indexOf('slow'));
      expect(order.indexOf('slow')).toBeLessThan(order.indexOf('after-slow'));
      expect(readExports(byName.get('after-slow'))).toEqual([['isAfter', 'true']]);
      expect(readError(byName.get('greedy'))).toMatch(
        /^Python ran out of memory: a browser gives it 4 GB at most\. Work on less data at once\.\n\nTraceback[^]*\nMemoryError$/
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'keep what values mean across languages, and keep Python code in Python',
    async () => {
      const results = await runFixture(startRuntime(), 'python-values');
      const byName = new Map(results.map(result => [result.name, result]));

      expect(readExports(byName.get('seen'))).toEqual([
        [
          'kinds',
          '["datetime", "2026-11-06T12:00:00+00:00", "int", true, "bytes", [1, 2, 255], true, true, true, true, true, true]'
        ],
        ['day', '2026-11-06T00:00:00.000Z'],
        ['bigger', '18446744073709551617n'],
        ['unknown', 'null'],
        ['point', '[1.5, "x"]'],
        ['aware', '2026-11-06T12:00:00.000Z'],
        ['lows', '[NaN, -Infinity]'],
        ['ring', 'Python list'],
        ['triple', 'Python function']
      ]);
      expect(readExports(byName.get('uses-code'))).toEqual([['tripled', '9']]);
      expect(readExports(byName.get('back'))).toEqual([
        ['biggerText', '"18446744073709551617"'],
        ['dayText', '"2026-11-06T00:00:00.000Z"'],
        ['isNull', 'true'],
        ['pointText', '"[1.5,\\"x\\"]"']
      ]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'stop when asked, after which Python starts afresh and the cells it lost run again',
    async () => {
      const runtime = startRuntime();
      const runId = runtime.host.run(readFixture('python-stop'));
      await runtime.waitFor(message => message.type === 'cell-started' && message.name === 'spin');
      runtime.host.stopCell('spin');

      const spin = await runtime.waitFor(message => readCellResult(message)?.name === 'spin');
      const reader = await runtime.waitFor(message => readExport(message, 'reader', 'shown') === '21');

      expect(readError(readCellResult(spin))).toBe(
        'This cell was stopped before it finished. Python starts afresh for the next run.'
      );
      expect(reader.type).toBe('cell-finished');
      expect(readNames(runtime.messages, 'before')).toEqual(['cell-finished', 'cell-finished']);
      expect(readNames(runtime.messages, 'spin')).toEqual(['cell-failed']);
      expect(
        runtime.messages.some(message => message.type === 'run-finished' && message.runId === runId)
      ).toBe(true);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "fail alone when Pyodide can't go on, after which Python starts afresh",
    async () => {
      const runtime = startRuntime();
      runtime.host.run(readFixture('python-fatal'));

      const after = await runtime.waitFor(message => readExport(message, 'after', 'after') === '2');

      expect(after.type).toBe('cell-finished');
      const crash = runtime.messages.find(message => readCellResult(message)?.name === 'crash');
      expect(readError(crash === undefined ? undefined : readCellResult(crash))).toMatch(
        /^Python stopped after an error it can't recover from: /
      );
      expect(readNames(runtime.messages, 'crash')).toEqual(['cell-failed']);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "send a line a background task prints to its own cell's log",
    async () => {
      const runtime = startRuntime();
      await runFixture(runtime, 'python-printing');
      await runtime.waitFor(message => message.type === 'cell-log' && message.name === 'background');

      const logged = runtime.messages.flatMap(message =>
        message.type === 'cell-log' ? message.entries.map(entry => [message.name, entry.text]) : []
      );
      expect(logged).toEqual([
        ['background', 'from background'],
        ['next', 'from next']
      ]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

function readExports(result: CellResult | undefined): readonly (readonly [string, string])[] {
  if (result?.type !== 'cell-finished') {
    throw new Error(`The cell didn't finish: ${JSON.stringify(result)}`);
  }
  return result.exports.map(entry => [entry.name, entry.preview]);
}

function readNames(messages: readonly RuntimeMessage[], cellName: string): readonly string[] {
  return messages.flatMap(message => {
    const result = readCellResult(message);
    return result?.name === cellName ? [result.type] : [];
  });
}

function readError(result: CellResult | undefined): string {
  if (result?.type !== 'cell-failed') {
    throw new Error(`The cell didn't fail: ${JSON.stringify(result)}`);
  }
  return result.error;
}
