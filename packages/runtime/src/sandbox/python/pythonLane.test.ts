import {loadPyodide} from '@typerionlabs/python/pyodide';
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
import RUN_CELL from '#/sandbox/python/runCell.py?raw';
import {describeUnreadUrl} from '#/sandbox/urlReads.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/** Long enough for a fresh frame to download Pyodide from its CDN and start it. */
const PYODIDE_TEST_TIMEOUT_MS = 90_000;

/** Port 1 on loopback has nothing listening, so a read there gets no response at all. */
const UNREACHABLE_HOST = '127.0.0.1:1';

/** Past what a sentence quotes whole, so the address is cut. */
const LONG_PATH_LENGTH = 300;

const NOT_FOUND_STATUS = 404;

const ADDRESSES_IMPORT = 'from cell.addresses import blocked, missing, unreachable, long, expected\n';

/** Short enough that a read with no answer ends in a test, and far shorter than the slow body. */
const TEST_ANSWER_BOUND_MS = 200;

/** What each browser's fetch says when no response came, as the cell runner pins them. */
const NETWORK_FAILURE_MESSAGES: readonly string[] = [
  'Failed to fetch',
  'Load failed',
  'NetworkError when attempting to fetch resource.'
];

/** Inside the bound, so a cancelled read is still waiting on its answer. */
const CANCEL_AFTER_S = 0.05;

/** Long enough for the abandoned fetch to settle and anything it leaves behind to print. */
const SETTLE_AFTER_S = 0.5;

const PYFETCH_SAID = `from pyodide.http import AbortError, pyfetch
try:
    said = await (await pyfetch(address)).string()
except AbortError as error:
    said = str(error)
said
`;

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
    "word a URL read no response came back from in its route's own error, and leave a 404 to the route",
    async () => {
      const runtime = startRuntime();
      const blocked = `${inject('beaconOrigin')}/private-stars.csv`;
      const missing = `${inject('beaconOrigin')}/missing-stars.csv`;
      const unreachable = `http://${UNREACHABLE_HOST}/stars.csv`;
      const long = `http://${UNREACHABLE_HOST}/${'a'.repeat(LONG_PATH_LENGTH)}`;
      const expected = {
        blocked: describeUnreadUrl(blocked),
        unreachable: describeUnreadUrl(unreachable),
        long: describeUnreadUrl(long),
        missing: `status ${NOT_FOUND_STATUS}`
      };
      const addresses = Object.entries({blocked, missing, unreachable, long})
        .map(([name, address]) => `${name} = ${JSON.stringify(address)}\n`)
        .join('');
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [
        {
          name: 'addresses',
          language: 'python',
          source: `${addresses}expected = ${JSON.stringify(expected)}\n__all__ = ['blocked', 'missing', 'unreachable', 'long', 'expected']\n`
        },
        {
          name: 'with-urllib',
          language: 'python',
          source: `import urllib.request\nimport urllib.error\n${ADDRESSES_IMPORT}def said(address):\n    try:\n        return f'status {urllib.request.urlopen(address).status}'\n    except urllib.error.URLError as error:\n        return str(error.reason)\n${checkSaid('said')}`
        },
        {
          name: 'with-requests',
          language: 'python',
          source: `import requests\n${ADDRESSES_IMPORT}def said(address):\n    try:\n        return f'status {requests.get(address).status_code}'\n    except requests.ConnectionError as error:\n        return str(error)\n${checkSaid('said')}`
        }
      ]);
      const results = runtime.messages.slice(boundary).flatMap(message => readCellResult(message) ?? []);

      expect(results.map(result => [result.name, result.type === 'cell-failed' ? result.error : ''])).toEqual(
        [
          ['addresses', ''],
          ['with-urllib', ''],
          ['with-requests', '']
        ]
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'route urllib through the browser only once a cell may read the web',
    async () => {
      const runtime = startRuntime();
      const url = `${inject('beaconOrigin')}/stars.csv`;
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [
        {
          name: 'plain',
          language: 'python',
          source: `import importlib\nopener = importlib.import_module('urllib.request').urlopen.__module__\n__all__ = ['opener']\n`
        },
        {
          name: 'reads-web',
          language: 'python',
          source: `import urllib.request\naddress = ${JSON.stringify(url)}\nopener = urllib.request.urlopen.__module__\n__all__ = ['opener']\n`
        }
      ]);
      const openers = runtime.messages
        .slice(boundary)
        .flatMap(
          message =>
            readExport(message, 'plain', 'opener') ?? readExport(message, 'reads-web', 'opener') ?? []
        );

      expect(openers).toEqual(['"urllib.request"', '"pyodide_http._urllib"']);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'find the pinned pyodide-http and pyfetch names the URL wording wraps',
    async () => {
      const runtime = startRuntime();
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [
        {
          name: 'wrapped-names',
          language: 'python',
          source: `import requests\nimport pyodide_http._requests\nimport pyodide_http._urllib\nfrom pyodide.http import _pyfetch\nimport inspect\nwanted = [(pyodide_http._urllib, 'send'), (pyodide_http._requests, 'send'), (_pyfetch, '_jsfetch')]\nmissing = ' '.join(f'{module.__name__}.{name}' for module, name in wanted if not hasattr(module, name))\nif 'fetcher' not in inspect.signature(_pyfetch.pyfetch).parameters:\n    missing += ' pyfetch(fetcher=)'\n__all__ = ['missing']\n`
        }
      ]);
      const found = runtime.messages
        .slice(boundary)
        .flatMap(message => readExport(message, 'wrapped-names', 'missing') ?? []);

      expect(found).toEqual(['""']);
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

describe('a pyfetch with no answer', () => {
  test(
    'reads as unanswered past its bound, from a host that never answers, refuses or is unreachable, and keeps a slow body whole',
    async () => {
      const python = await loadUrlReadingPython();
      const beacon = inject('beaconOrigin');
      const addresses = {
        silent: `${beacon}/silent-stars.csv`,
        blocked: `${beacon}/private-stars.csv`,
        unreachable: `http://${UNREACHABLE_HOST}/stars.csv`,
        long: `http://${UNREACHABLE_HOST}/${'a'.repeat(LONG_PATH_LENGTH)}`,
        slow: `${beacon}/slow-stars.csv`
      };
      const said: Record<string, unknown> = {};
      for (const [name, address] of Object.entries(addresses)) {
        python.globals.set('address', address);
        said[name] = await python.runPythonAsync(PYFETCH_SAID);
      }

      expect(said).toEqual({
        silent: describeUnreadUrl(addresses.silent),
        blocked: describeUnreadUrl(addresses.blocked),
        unreachable: describeUnreadUrl(addresses.unreachable),
        long: describeUnreadUrl(addresses.long),
        slow: 'name,peak\nsun,500\n'
      });
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "keeps the browser's own words for a request it refuses to send",
    async () => {
      const python = await loadUrlReadingPython();
      const address = `${inject('beaconOrigin')}/stars.csv`;
      python.globals.set('address', address);

      // A browser may refuse it as pyfetch builds the request, before any fetch, or as it fetches.
      const said = await python.runPythonAsync(`from pyodide.ffi import JsException
from pyodide.http import AbortError, pyfetch
try:
    said = await (await pyfetch(address, headers={'bad header': 'x'})).string()
except (AbortError, JsException) as error:
    said = str(error)
said
`);

      expect(said).not.toBe(describeUnreadUrl(address));
      expect(said).toEqual(expect.any(String));
      expect(said).not.toBe('');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test.each([...NETWORK_FAILURE_MESSAGES, 'Something else went wrong'])(
    "reads a fetch that failed with %j as unanswered only when it is a browser's network failure",
    async message => {
      const python = await loadUrlReadingPython(message);
      const address = `${inject('beaconOrigin')}/stars.csv`;
      python.globals.set('address', address);

      const said = await python.runPythonAsync(PYFETCH_SAID);

      expect(said).toBe(NETWORK_FAILURE_MESSAGES.includes(message) ? describeUnreadUrl(address) : message);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'settles quietly when a cell is cancelled while it waits',
    async () => {
      const python = await loadUrlReadingPython();
      const printed: string[] = [];
      python.setStderr({batched: text => printed.push(text)});
      python.globals.set('address', `${inject('beaconOrigin')}/silent-stars.csv`);

      await python.runPythonAsync(`import asyncio, gc
from pyodide.http import pyfetch
waiting = asyncio.ensure_future(pyfetch(address))
await asyncio.sleep(${CANCEL_AFTER_S})
waiting.cancel()
try:
    await waiting
except asyncio.CancelledError:
    pass
await asyncio.sleep(${SETTLE_AFTER_S})
gc.collect()
await asyncio.sleep(${SETTLE_AFTER_S})
`);

      expect(printed).toEqual([]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/**
 * A bare interpreter with the cell runner's URL reads, bounded at `TEST_ANSWER_BOUND_MS`. With
 * `rejection`, every fetch fails as a TypeError with that message, as a browser's fetch would.
 */
async function loadUrlReadingPython(rejection?: string): Promise<Awaited<ReturnType<typeof loadPyodide>>> {
  const python = await loadPyodide();
  python.runPython(RUN_CELL);
  if (rejection !== undefined) {
    python.globals.set('rejection', rejection);
    python.runPython(
      "from pyodide.code import run_js\nfrom pyodide.http import _pyfetch\n_pyfetch._jsfetch = run_js('(message) => () => Promise.reject(new TypeError(message))')(rejection)"
    );
  }
  const configure = python.globals.get('configure_url_reads') as (
    describe: typeof describeUnreadUrl,
    boundMs: number
  ) => void;
  configure(describeUnreadUrl, TEST_ANSWER_BOUND_MS);
  return python;
}

/** Checks each address's answer against `expected` in the cell, raising with every one that differs. */
function checkSaid(call: string): string {
  return `problems = []\nfor name, address in [('blocked', blocked), ('missing', missing), ('unreachable', unreachable), ('long', long)]:\n    answer = ${call}(address)\n    if answer != expected[name]:\n        problems.append(f'{name}: {answer}')\nif problems:\n    raise AssertionError('\\n'.join(problems))\n`;
}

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
