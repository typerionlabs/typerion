import {computeSha256} from '@typerionlabs/python/hash';
import {loadPyodide} from '@typerionlabs/python/pyodide';
import {afterEach, describe, expect, inject, test} from 'vite-plus/test';

import type {FileAnswer} from '#/createRuntimeHost.ts';
import {
  disposers,
  readCellResult,
  readExport,
  readFixture,
  runAndWait,
  runFixture,
  startRuntime
} from '#/runtimeHost.fixture.ts';
import type {CellResult, Runtime} from '#/runtimeHost.fixture.ts';
import RUN_CELL from '#/sandbox/python/runCell.py?raw';
import {describeUnreadUrl, NETWORK_FAILURE_MESSAGES} from '#/sandbox/urlReads.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import type {RunCell, RuntimeMessage} from '#/schemas/messages.ts';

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

/** The trial's housing table: 20,640 rows, nine numbers and one text column, split as the textbook does. */
const HOUSING_SPLIT = `import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedShuffleSplit

rows = 20_640
random = np.random.default_rng(42)
housing = pd.DataFrame({name: random.uniform(0, 100, rows) for name in [
    'longitude', 'latitude', 'housing_median_age', 'total_rooms', 'total_bedrooms',
    'population', 'households', 'median_income', 'median_house_value']})
housing.loc[::100, 'total_bedrooms'] = np.nan
housing['ocean_proximity'] = random.choice(['INLAND', 'NEAR BAY', '<1H OCEAN'], rows)
housing['income_cat'] = pd.cut(housing['median_income'], bins=[0., 20, 40, 60, 80, np.inf], labels=[1, 2, 3, 4, 5])
split = StratifiedShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
for train_index, test_index in split.split(housing, housing['income_cat']):
    strat_train_set = housing.loc[train_index]
    strat_test_set = housing.loc[test_index]
__all__ = ['housing', 'strat_train_set', 'strat_test_set']
`;

/** Long enough to start Pyodide and load pandas and Polars from its CDN as well. */
const PYODIDE_PACKAGES_TIMEOUT_MS = 180_000;

const STARS_CSV = 'name,peak\nVega,500\n';

/** `data/stars.csv` at a new pin, which the Worker replaces the old one with. */
const NEW_STARS_CSV = 'name,peak\nDeneb,700\n';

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
    'a Python reader can change its private data without changing the producer or another reader',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'owner',
          language: 'python',
          source: "rows = [{'n': 1}]\n__all__ = ['rows']"
        },
        {
          name: 'writer',
          language: 'python',
          source: "from cell.owner import rows\nrows[0]['n'] = 9\n__all__ = ['rows']"
        },
        {
          name: 'reader',
          language: 'python',
          source:
            "from cell.owner import rows\nfrom cell.writer import rows as changed\nanswer = rows[0]['n'] * 10 + changed[0]['n']\n__all__ = ['answer']"
        }
      ]);
      const results = runtime.messages.flatMap(message => {
        const result = readCellResult(message);
        return result === undefined ? [] : [result];
      });
      expect(results.map(result => result.type)).toEqual(['cell-finished', 'cell-finished', 'cell-finished']);
      expect(readExports(results.find(result => result.name === 'reader'))).toEqual([['answer', '19']]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'reads captured constants by exported name',
    async () => {
      const runtime = startRuntime();
      const cells: readonly RunCell[] = [
        {
          name: 'constants',
          language: 'python',
          source: [
            'from typerion.constants.astronomy import ASTRONOMICAL_UNIT',
            'from typerion.constants.physics import STEFAN_BOLTZMANN_CONSTANT',
            'au = ASTRONOMICAL_UNIT',
            'sigma = STEFAN_BOLTZMANN_CONSTANT',
            "__all__ = ['au', 'sigma']"
          ].join('\n')
        }
      ];
      const runId = runtime.host.run(cells, undefined, {
        dependencies: {
          imports: {
            'typerion:constants/astronomy': 'astronomy',
            'typerion:constants/physics': 'physics'
          },
          importsByCell: {
            constants: ['typerion:constants/astronomy', 'typerion:constants/physics']
          },
          modules: [
            {
              specifier: 'astronomy',
              javascript: 'export const ASTRONOMICAL_UNIT = 149597870700;',
              imports: []
            },
            {
              specifier: 'physics',
              javascript: 'export const STEFAN_BOLTZMANN_CONSTANT = 5.670374419e-8;',
              imports: []
            }
          ],
          notebooks: []
        }
      });
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const result = runtime.messages.find(message => readCellResult(message)?.name === 'constants');
      expect(result && readExport(result, 'constants', 'au')).toBe('149597870700');
      expect(result && readExport(result, 'constants', 'sigma')).toBe('5.670374419e-8');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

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

      const byName = new Map(results.map(result => [result.name, result]));
      const scaledUp = byName.get('scaled-up');
      const reader = byName.get('reader');
      expect(readExports(scaledUp)).toEqual([
        ['doubled', '4'],
        ['label', '"4 m"'],
        ['missing', 'true']
      ]);
      expect(readExports(reader)).toEqual([['message', '"4 m from 4"']]);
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

      for (const name of ['given', 'seen', 'uses-code', 'back', 'roundtrip']) {
        expect(byName.get(name)).toMatchObject({type: 'cell-finished'});
      }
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
    'targeted Python runs retain unselected cell namespaces and only run selected bodies',
    async () => {
      const runtime = startRuntime();
      const a: RunCell = {
        name: 'a',
        language: 'python',
        source: `import builtins
if not hasattr(builtins, 'runs'):
    builtins.runs = {}
builtins.runs['a'] = builtins.runs.get('a', 0) + 1
value = 10
__all__ = ['value']
`
      };
      const b: RunCell = {
        name: 'b',
        language: 'python',
        source: `import builtins
from cell.a import value
builtins.runs['b'] = builtins.runs.get('b', 0) + 1
result = value * 2
counts = [builtins.runs.get(name, 0) for name in ['a', 'b', 'c']]
__all__ = ['result', 'counts']
`
      };
      const c: RunCell = {
        name: 'c',
        language: 'python',
        source: `import builtins
builtins.runs['c'] = builtins.runs.get('c', 0) + 1
marker = builtins.runs['c'] * 100
counts = [builtins.runs.get(name, 0) for name in ['a', 'b', 'c']]
__all__ = ['marker', 'counts']
`
      };
      const cells = [a, b, c];
      await runAndWait(runtime, cells);
      const initial = runtime.messages.flatMap(message => readCellResult(message) ?? []);
      expect(readExports(initial.find(result => result.name === 'c'))).toEqual([
        ['marker', '100'],
        ['counts', '[1, 1, 1]']
      ]);

      const unrelatedBoundary = runtime.messages.length;
      const unrelatedRun = runtime.host.run(cells, undefined, {execute: ['c']});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === unrelatedRun);
      const unrelated = runtime.messages
        .slice(unrelatedBoundary)
        .flatMap(message => readCellResult(message) ?? []);
      expect(unrelated.map(result => result.name)).toEqual(['c']);
      expect(readExports(unrelated[0])).toEqual([
        ['marker', '200'],
        ['counts', '[1, 1, 2]']
      ]);

      const probe: RunCell = {
        name: 'probe',
        language: 'python',
        source: `from cell.a import value
from cell.b import result
from cell.c import marker
values = [value, result, marker]
__all__ = ['values']
`
      };
      const probeRun = runtime.host.run([...cells, probe], undefined, {execute: ['probe']});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === probeRun);
      expect(runtime.messages.flatMap(message => readExport(message, 'probe', 'values') ?? [])).toEqual([
        '[10, 20, 200]'
      ]);

      const edited = [{...a, source: a.source.replace('value = 10', 'value = 15')}, b, c];
      const editedBoundary = runtime.messages.length;
      const editedRun = runtime.host.run(edited, undefined, {execute: ['a', 'b']});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === editedRun);
      const updated = runtime.messages
        .slice(editedBoundary)
        .flatMap(message => readCellResult(message) ?? []);
      expect(updated.map(result => result.name)).toEqual(['a', 'b']);
      expect(readExports(updated[1])).toEqual([
        ['result', '30'],
        ['counts', '[2, 2, 2]']
      ]);

      const finalProbeRun = runtime.host.run([...edited, probe], undefined, {execute: ['probe']});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === finalProbeRun);
      expect(runtime.messages.flatMap(message => readExport(message, 'probe', 'values') ?? [])).toEqual([
        '[10, 20, 200]',
        '[15, 30, 200]'
      ]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'Python rerun cancels old tasks without cancelling kept work or its new body',
    async () => {
      const runtime = startRuntime();
      const first: RunCell = {
        name: 'a',
        language: 'python',
        source: `import asyncio
import builtins
builtins._rerun_a_started = asyncio.Event()
builtins._rerun_a_stopped = asyncio.Event()

async def background():
    builtins._rerun_a_started.set()
    try:
        await asyncio.Event().wait()
    finally:
        builtins._rerun_a_stopped.set()

builtins._rerun_a_task = asyncio.create_task(background())
await builtins._rerun_a_started.wait()
__all__ = []
`
      };
      const kept: RunCell = {
        name: 'b',
        language: 'python',
        source: `import asyncio
import builtins
label = 'kept B'
builtins._rerun_b_started = asyncio.Event()
builtins._rerun_b_release = asyncio.Event()

async def background():
    builtins._rerun_b_started.set()
    await builtins._rerun_b_release.wait()
    return 'kept B finished'

builtins._rerun_b_task = asyncio.create_task(background())
await builtins._rerun_b_started.wait()
__all__ = ['label']
`
      };
      await runAndWait(runtime, [first, kept]);
      const boundary = runtime.messages.length;
      const runId = runtime.host.run(
        [
          {
            ...first,
            source: `import asyncio
import builtins
from cell.b import label
if builtins._rerun_a_task.cancelling() == 0:
    raise AssertionError('Previous A task was not cancelled before the new body.')
if builtins._rerun_b_task.done() or builtins._rerun_b_task.cancelling():
    raise AssertionError('Rerunning A stopped kept B.')
try:
    await builtins._rerun_a_task
except asyncio.CancelledError:
    pass
old_stopped = builtins._rerun_a_task.cancelled() and builtins._rerun_a_stopped.is_set()
builtins._rerun_b_release.set()
kept_result = await builtins._rerun_b_task
answer = label + ': new A'
__all__ = ['old_stopped', 'kept_result', 'answer']
`
          },
          kept
        ],
        undefined,
        {execute: ['a']}
      );
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const results = runtime.messages.slice(boundary).flatMap(message => readCellResult(message) ?? []);
      expect(results.map(result => result.name)).toEqual(['a']);
      expect(readExports(results[0])).toEqual([
        ['old_stopped', 'true'],
        ['kept_result', '"kept B finished"'],
        ['answer', '"kept B: new A"']
      ]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'late Python cleanup cannot change replacement views or controls',
    async () => {
      const runtime = startRuntime();
      const initialValue = 2;
      const keptValue = 4;
      const changedValue = 7;
      const changedKeptValue = 8;
      const previous: RunCell = {
        name: 'a',
        language: 'python',
        source: `import asyncio
import builtins
import typerion.input as ui
from typerion.view import svg
builtins._late_started = asyncio.Event()
builtins._late_cleanup_started = asyncio.Event()
builtins._late_release = asyncio.Event()
builtins._late_rejected = []

async def background():
    builtins._late_started.set()
    try:
        await asyncio.Event().wait()
    finally:
        builtins._late_cleanup_started.set()
        await builtins._late_release.wait()
        try:
            ui.slider(min=0, max=10, value=9, label='current A')
        except RuntimeError:
            builtins._late_rejected.append('control')
        try:
            svg('<svg><text>stale cleanup</text></svg>')
        except RuntimeError:
            builtins._late_rejected.append('view')

builtins._late_task = asyncio.create_task(background())
await builtins._late_started.wait()
__all__ = []
`
      };
      const kept: RunCell = {
        name: 'b',
        language: 'python',
        source: `import typerion.input as ui
from typerion.view import svg
value = ui.slider(min=0, max=10, value=${keptValue}, label='kept B')
svg(f'<svg><text>kept B {value}</text></svg>')
__all__ = ['value']
`
      };
      await runAndWait(runtime, [previous, kept]);
      const current: RunCell = {
        name: 'a',
        language: 'python',
        source: `import builtins
import typerion.input as ui
from typerion.view import svg
await builtins._late_cleanup_started.wait()
value = ui.slider(min=0, max=10, value=${initialValue}, label='current A')
svg(f'<svg><text>current A {value}</text></svg>')
__all__ = ['value']
`
      };
      const replacedRun = runtime.host.run([current, kept], undefined, {execute: ['a']});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === replacedRun);
      expect(runtime.messages.findLast(message => readCellResult(message)?.name === 'a')).toMatchObject({
        type: 'cell-finished',
        display: {kind: 'svg', markup: `<svg><text>current A ${initialValue}</text></svg>`}
      });
      const boundary = runtime.messages.length;
      const releasedRun = runtime.host.run(
        [
          current,
          kept,
          {
            name: 'release',
            language: 'python',
            source: `import asyncio
import builtins
builtins._late_release.set()
try:
    await builtins._late_task
except asyncio.CancelledError:
    pass
from cell.a import value as current_value
from cell.b import value as kept_value
control_rejected = 'control' in builtins._late_rejected
view_rejected = 'view' in builtins._late_rejected
__all__ = ['control_rejected', 'view_rejected', 'current_value', 'kept_value']
`
          }
        ],
        undefined,
        {execute: ['release']}
      );
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === releasedRun);
      const results = runtime.messages.slice(boundary).flatMap(message => readCellResult(message) ?? []);
      expect(results.map(result => result.name)).toEqual(['release']);
      expect(readExports(results[0])).toEqual([
        ['control_rejected', 'true'],
        ['view_rejected', 'true'],
        ['current_value', String(initialValue)],
        ['kept_value', String(keptValue)]
      ]);
      runtime.host.setControl('a', 0, changedValue);
      await runtime.waitFor(message => readExport(message, 'a', 'value') === String(changedValue));
      expect(runtime.messages.findLast(message => readCellResult(message)?.name === 'a')).toMatchObject({
        display: {kind: 'svg', markup: `<svg><text>current A ${changedValue}</text></svg>`}
      });
      runtime.host.setControl('b', 0, changedKeptValue);
      await runtime.waitFor(message => readExport(message, 'b', 'value') === String(changedKeptValue));
      expect(runtime.messages.findLast(message => readCellResult(message)?.name === 'b')).toMatchObject({
        display: {kind: 'svg', markup: `<svg><text>kept B ${changedKeptValue}</text></svg>`}
      });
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

  test(
    'hints only for an unshown non-None final value and evaluates calls once',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'bare', language: 'python', source: 'rows = [1, 2]\nrows'},
        {
          name: 'call',
          language: 'python',
          source:
            'calls = 0\ndef once():\n    global calls\n    calls += 1\n    assert calls == 1\n    return 0\nonce()'
        },
        {name: 'none', language: 'python', source: 'def nothing():\n    pass\nnothing()'},
        {name: 'printed', language: 'python', source: 'rows = [1, 2]\nprint(len(rows))\nrows'},
        {name: 'shared', language: 'python', source: 'rows = [1, 2]\n__all__ = ["rows"]\nrows'},
        {
          name: 'shown',
          language: 'python',
          source: 'from typerion.view import table\nrows = [{"n": 1}]\ntable(rows)\nrows'
        },
        {
          name: 'controlled',
          language: 'python',
          source: 'from typerion.input import slider\nslider(min=0, max=10, value=1, label="Count")'
        },
        {name: 'assigned', language: 'python', source: 'rows = [1, 2]'}
      ]);

      const warned = runtime.messages.flatMap(message =>
        message.type === 'cell-log'
          ? message.entries.filter(entry => entry.level === 'warn').map(entry => [message.name, entry.text])
          : []
      );
      expect(warned.map(([name]) => name)).toEqual(['bare', 'call']);
      expect(warned[0]?.[1]).toContain('print(rows)');
      expect(warned[0]?.[1]).toContain('__all__');
      expect(warned[1]?.[1]).toContain('print(once())');
      expect(readNames(runtime.messages, 'call')).toEqual(['cell-finished']);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'points an unshown data-frame result to table without rendering it',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'frame',
          language: 'python',
          source: 'import pandas as pd\ndf = pd.DataFrame({"coffee": ["Espresso"], "sales": [12]})\ndf.head()'
        }
      ]);
      const warnings = runtime.messages.flatMap(message =>
        message.type === 'cell-log'
          ? message.entries.filter(entry => entry.level === 'warn').map(entry => entry.text)
          : []
      );
      expect(warnings).toEqual([
        'This data frame was not shown: import table with `from typerion.view import table` and call `table(df.head())`.'
      ]);
      const result = runtime.messages.findLast(message => readCellResult(message)?.name === 'frame');
      expect(result).toMatchObject({type: 'cell-finished', exports: []});
    },
    PYODIDE_PACKAGES_TIMEOUT_MS
  );

  test(
    'explains notebook magics without leaking a Python syntax traceback',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'inline', language: 'python', source: '%matplotlib inline\nimport math'},
        {name: 'timed', language: 'python', source: '%%time\nprint(1)'},
        {name: 'install', language: 'python', source: '!pip install pandas'}
      ]);
      for (const name of ['inline', 'timed', 'install']) {
        const result = runtime.messages.findLast(message => readCellResult(message)?.name === name);
        expect(result).toMatchObject({
          type: 'cell-failed',
          error:
            'Notebook magics are not Python: remove this line and import packages by name instead of installing them.'
        });
      }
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

describe("Python cells reading their notebook's files, with Pyodide live from its CDN", () => {
  test(
    'read a listed file by its absolute /data path, name one the notebook lacks, refuse a write there, and relink a removed /data',
    async () => {
      const {runtime, files} = await startWithStars();
      const first = await runWithFiles(runtime, files, [
        {
          name: 'rooted',
          language: 'python',
          source:
            "import os\nbefore = sorted(os.listdir('/notebook/data'))\ntext = open('/data/stars.csv').read()\nsame = text == open('data/stars.csv').read()\n__all__ = ['before', 'text', 'same']\n"
        },
        {
          name: 'rooted-again',
          language: 'python',
          source: "text = open('/data/stars.csv').read()\n__all__ = ['text']\n"
        },
        {name: 'lacking', language: 'python', source: "open('/data/none.csv')\n"},
        {
          name: 'refused',
          language: 'python',
          source: [
            'try:',
            "    open('/data/new.csv', 'w')",
            "    written = 'allowed'",
            'except OSError as error:',
            "    written = f'{type(error).__name__}: {error}'",
            "__all__ = ['written']",
            ''
          ].join('\n')
        }
      ]);
      const removed = await runWithFiles(runtime, files, [
        {name: 'removes', language: 'python', source: "import os\nos.unlink('/data')\n"}
      ]);
      const repaired = await runWithFiles(runtime, files, [
        {
          name: 'again',
          language: 'python',
          source:
            "import os\ntext = open('/data/stars.csv').read()\nafter = sorted(os.listdir('/notebook/data'))\nkept = open('/notebook/data/stars.csv').read()\n__all__ = ['text', 'after', 'kept']\n"
        }
      ]);
      const byName = new Map([...first, ...removed].map(result => [result.name, result]));
      const stars = JSON.stringify(STARS_CSV);

      expect(readExports(byName.get('rooted'))).toEqual([
        ['before', '["stars.csv"]'],
        ['text', stars],
        ['same', 'true']
      ]);
      expect(readExports(byName.get('rooted-again'))).toEqual([['text', stars]]);
      expect(readError(byName.get('lacking'))).toBe('This notebook has no file `data/none.csv`.');
      expect(readExports(byName.get('refused'))).toEqual([
        ['written', '"PermissionError: [Errno 2] Permission denied: \'/data/new.csv\'"']
      ]);
      expect(byName.get('removes')?.type).toBe('cell-finished');
      expect(readExports(repaired[0])).toEqual([
        ['text', stars],
        ['after', '["stars.csv"]'],
        ['kept', stars]
      ]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'leave a /data the author made in place, whether a link of their own or a folder, for every later cell',
    async () => {
      const {runtime, files} = await startWithStars();
      const reads = "text = open('/data/stars.csv').read()\n__all__ = ['text']\n";
      const linked = await runWithFiles(runtime, files, [
        {
          name: 'links',
          language: 'python',
          source: [
            'import os',
            "os.makedirs('/tmp/mine', exist_ok=True)",
            "with open('/tmp/mine/stars.csv', 'w') as mine:",
            "    mine.write('mine')",
            "os.unlink('/data')",
            "os.symlink('/notebook/data/../../tmp/mine', '/data')",
            ''
          ].join('\n')
        }
      ]);
      const throughLink = await runWithFiles(runtime, files, [
        {name: 'reads', language: 'python', source: reads}
      ]);
      const folder = await runWithFiles(runtime, files, [
        {
          name: 'makes',
          language: 'python',
          source:
            "import os\nos.unlink('/data')\nos.mkdir('/data')\nwith open('/data/stars.csv', 'w') as own:\n    own.write('folder')\n"
        }
      ]);
      const inFolder = await runWithFiles(runtime, files, [
        {name: 'reads', language: 'python', source: reads}
      ]);

      expect([...linked, ...folder].map(result => result.type)).toEqual(['cell-finished', 'cell-finished']);
      expect([throughLink[0], inFolder[0]].map(result => readExports(result))).toEqual([
        [['text', '"mine"']],
        [['text', '"folder"']]
      ]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'open a listed file by either spelling from /notebook, through open(), pandas and Polars, and write anywhere but in data/',
    async () => {
      const {runtime, files, repinned} = await startWithStars();
      const first = await runWithFiles(runtime, files, [
        {
          name: 'opened',
          language: 'python',
          source:
            "import os\ntext = open('data/stars.csv').read()\ndotted = open('./data/stars.csv').read()\nwhere = os.getcwd()\n__all__ = ['text', 'dotted', 'where']\n"
        },
        {
          name: 'with-pandas',
          language: 'python',
          source:
            "import pandas\ntext = pandas.read_csv('data/stars.csv').to_csv(index=False)\n__all__ = ['text']\n"
        },
        {
          name: 'wrapped',
          language: 'python',
          source:
            "import io\nwith open('data/stars.csv', mode='r', encoding='utf-8') as handle:\n    first = handle.readline()\nsame = open is io.open\n__all__ = ['first', 'same']\n"
        },
        {
          name: 'with-polars',
          language: 'python',
          source: "import polars\ntext = polars.read_csv('data/stars.csv').write_csv()\n__all__ = ['text']\n"
        },
        {
          name: 'writes',
          language: 'python',
          source: [
            'import os',
            'def attempt(action):',
            '    try:',
            '        action()',
            "        return 'allowed'",
            '    except OSError as error:',
            "        return f'{type(error).__name__}: {error}'",
            "overwritten = attempt(lambda: open('data/stars.csv', 'w'))",
            "created = attempt(lambda: open('data/new.csv', 'w'))",
            "deleted = attempt(lambda: os.remove('data/stars.csv'))",
            "renamed = attempt(lambda: os.rename('data/stars.csv', 'data/moved.csv'))",
            "with open('/notebook/out.csv', 'w') as out:",
            "    out.write('kept')",
            "__all__ = ['overwritten', 'created', 'deleted', 'renamed']",
            ''
          ].join('\n')
        }
      ]);
      const rerun = await runWithFiles(runtime, files, [
        {
          name: 'again',
          language: 'python',
          source:
            "out = open('out.csv').read()\ntext = open('data/stars.csv').read()\n__all__ = ['out', 'text']\n"
        }
      ]);
      const changed = await runWithFiles(runtime, repinned, [
        {
          name: 'changed',
          language: 'python',
          source:
            "text = open('data/stars.csv').read()\nmoons = open('data/raw/moons.csv').read()\n__all__ = ['text', 'moons']\n"
        }
      ]);

      const stars = JSON.stringify(STARS_CSV);
      expect(Object.fromEntries(first.map(result => [result.name, readExports(result)]))).toEqual({
        opened: [
          ['text', stars],
          ['dotted', stars],
          ['where', '"/notebook"']
        ],
        'with-pandas': [['text', stars]],
        wrapped: [
          ['first', JSON.stringify('name,peak\n')],
          ['same', 'true']
        ],
        'with-polars': [['text', stars]],
        writes: [
          ['overwritten', '"PermissionError: [Errno 2] Permission denied: \'data/stars.csv\'"'],
          ['created', '"PermissionError: [Errno 2] Permission denied: \'data/new.csv\'"'],
          ['deleted', '"PermissionError: [Errno 2] Permission denied: \'data/stars.csv\'"'],
          [
            'renamed',
            "\"PermissionError: [Errno 2] Permission denied: 'data/stars.csv' -> 'data/moved.csv'\""
          ]
        ]
      });
      expect(rerun.map(result => readExports(result))).toEqual([
        [
          ['out', '"kept"'],
          ['text', stars]
        ]
      ]);
      expect(changed.map(result => readExports(result))).toEqual([
        [
          ['text', JSON.stringify(NEW_STARS_CSV)],
          ['moons', stars]
        ]
      ]);
    },
    PYODIDE_PACKAGES_TIMEOUT_MS
  );

  test(
    'fail a built path with the sentence to name it, a path in another case or one the notebook lacks with theirs, and keep the error a cell catches',
    async () => {
      const {runtime, files} = await startWithStars();
      const results = await runWithFiles(runtime, files, [
        {name: 'built', language: 'python', source: "open('data/' + 'stars.csv')\n"},
        {name: 'dotted', language: 'python', source: "open('./data/' + 'stars.csv')\n"},
        {name: 'miscased', language: 'python', source: "open('data/' + 'Stars.csv')\n"},
        {name: 'lacking', language: 'python', source: "open('data/none.csv')\n"},
        {name: 'writes-missing', language: 'python', source: "open('data/new/out.csv', 'w')\n"},
        {name: 'absolute', language: 'python', source: "open('/notebook/data/' + 'stars.csv')\n"},
        {
          name: 'pandas',
          language: 'python',
          source: "import pandas\npandas.read_csv('data/' + 'stars.csv')\n"
        },
        {
          name: 'polars',
          language: 'python',
          source: "import polars\npolars.read_csv('data/' + 'stars.csv')\n"
        },
        {
          name: 'caught',
          language: 'python',
          source: [
            'import pandas',
            'import polars',
            'def catch(read):',
            '    try:',
            "        read('data/' + 'stars.csv')",
            '    except FileNotFoundError as error:',
            "        return f'{type(error).__name__} {error.filename!r}'",
            'opened = catch(open)',
            'with_pandas = catch(pandas.read_csv)',
            'with_polars = catch(polars.read_csv)',
            "__all__ = ['opened', 'with_pandas', 'with_polars']",
            ''
          ].join('\n')
        }
      ]);
      const byName = new Map(results.map(result => [result.name, result]));
      const built =
        "This cell builds the path `data/stars.csv` as it runs, and Typerion loads only the files a cell names. Write `'data/stars.csv'` in the cell as text.";

      expect(
        ['built', 'dotted', 'miscased', 'lacking', 'pandas'].map(name => [name, readError(byName.get(name))])
      ).toEqual([
        ['built', built],
        ['dotted', built],
        [
          'miscased',
          "This cell reads `data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`."
        ],
        ['lacking', 'This notebook has no file `data/none.csv`.'],
        ['pandas', built]
      ]);
      expect(readError(byName.get('absolute'))).toContain(
        "FileNotFoundError: [Errno 44] No such file or directory: '/notebook/data/stars.csv'"
      );
      expect(readError(byName.get('writes-missing'))).toContain(
        "FileNotFoundError: [Errno 44] No such file or directory: 'data/new/out.csv'"
      );
      expect(readError(byName.get('polars'))).toContain('FileNotFoundError');
      expect(readError(byName.get('polars'))).not.toBe(built);
      expect(readExports(byName.get('caught'))).toEqual([
        ['opened', '"FileNotFoundError \'data/stars.csv\'"'],
        ['with_pandas', '"FileNotFoundError \'data/stars.csv\'"'],
        ['with_polars', '"FileNotFoundError None"']
      ]);
    },
    PYODIDE_PACKAGES_TIMEOUT_MS
  );
});

describe('long Python exports, shared with other languages only when they import them', () => {
  test(
    'a stratified split shares three housing frames with Python, and its test set with TypeScript',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'split', language: 'python', source: HOUSING_SPLIT},
        {
          name: 'python-reader',
          language: 'python',
          source:
            "from cell.split import housing, strat_train_set\ntrain_rows = len(strat_train_set)\nall_rows = len(housing)\n__all__ = ['train_rows', 'all_rows']"
        },
        {
          name: 'typescript-reader',
          javascript: `import {strat_test_set} from 'cell:split';
export const testRows = strat_test_set.length;
export const isFrozen = Object.isFrozen(strat_test_set) && Object.isFrozen(strat_test_set[4127]);
export const lastPlace = typeof strat_test_set[4127].ocean_proximity;`
        }
      ]);
      const results = readResultsByName(runtime);
      const split = readExports(results.get('split'));
      expect(split.map(([name]) => name)).toEqual(['housing', 'strat_train_set', 'strat_test_set']);
      expect(split[2]?.[1]).toMatch(/^\[\{index: \d+, longitude: /);
      expect(readExports(results.get('python-reader'))).toEqual([
        ['train_rows', '16512'],
        ['all_rows', '20640']
      ]);
      expect(readExports(results.get('typescript-reader'))).toEqual([
        ['isFrozen', 'true'],
        ['lastPlace', '"string"'],
        ['testRows', '4128']
      ]);
    },
    PYODIDE_PACKAGES_TIMEOUT_MS
  );

  test(
    'too much data to protect fails the TypeScript cell that imports it, not the Python cell that shares it',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'wide',
          language: 'python',
          source:
            "import pandas as pd\nframe = pd.DataFrame({'a': range(200_000), 'b': 0.5, 'c': 1})\n__all__ = ['frame']"
        },
        {
          name: 'python-reader',
          language: 'python',
          source: "from cell.wide import frame\ntotal = int(frame['a'].sum())\n__all__ = ['total']"
        },
        {
          name: 'typescript-reader',
          javascript: "import {frame} from 'cell:wide';\nexport const rows = frame.length;"
        }
      ]);
      const results = readResultsByName(runtime);
      expect(results.get('wide')?.type).toBe('cell-finished');
      expect(readExports(results.get('python-reader'))).toEqual([['total', '19999900000']]);
      const failed = results.get('typescript-reader');
      expect(failed?.type === 'cell-failed' && failed.error).toContain(
        'This cell shares too much plain data to protect in one run (100,000 objects or arrays, or 500,000 properties). Share a smaller result.'
      );
    },
    PYODIDE_PACKAGES_TIMEOUT_MS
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
    boundMs: number,
    networkFailureMessages: readonly string[]
  ) => void;
  configure(describeUnreadUrl, TEST_ANSWER_BOUND_MS, NETWORK_FAILURE_MESSAGES);
  return python;
}

/** Checks each address's answer against `expected` in the cell, raising with every one that differs. */
function checkSaid(call: string): string {
  return `problems = []\nfor name, address in [('blocked', blocked), ('missing', missing), ('unreachable', unreachable), ('long', long)]:\n    answer = ${call}(address)\n    if answer != expected[name]:\n        problems.append(f'{name}: {answer}')\nif problems:\n    raise AssertionError('\\n'.join(problems))\n`;
}

/**
 * A runtime whose store holds `data/stars.csv` at two versions, the lock that lists the first, and one
 * that lists the second beside a new nested `data/raw/moons.csv`.
 */
async function startWithStars(): Promise<{
  readonly runtime: Runtime;
  readonly files: Readonly<Record<string, string>>;
  readonly repinned: Readonly<Record<string, string>>;
}> {
  const versions = await Promise.all(
    [STARS_CSV, NEW_STARS_CSV].map(async text => {
      const bytes = new TextEncoder().encode(text);
      return [await computeSha256(bytes.slice(), 'hex'), bytes] as const;
    })
  );
  const bytesBySha = new Map(versions);
  const runtime = startRuntime(undefined, 'light', {
    readDataFile: sha256 => {
      const bytes = bytesBySha.get(sha256);
      if (bytes === undefined) {
        throw new Error(`The store has no file at ${sha256}.`);
      }
      return Promise.resolve<FileAnswer>({kind: 'file', bytes: bytes.slice()});
    }
  });
  const [[stars], [newStars]] = versions;
  return {
    runtime,
    files: {'data/stars.csv': stars},
    repinned: {'data/stars.csv': newStars, 'data/raw/moons.csv': stars}
  };
}

/** @sideEffect Runs the cells under the lock's `files`, and waits for the run to finish. */
async function runWithFiles(
  runtime: Runtime,
  files: Readonly<Record<string, string>>,
  cells: readonly RunCell[]
): Promise<readonly CellResult[]> {
  const runId = runtime.host.run(cells, new Map(), {files});
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return runtime.messages.flatMap(message => {
    const result = readCellResult(message);
    return result !== undefined && 'runId' in result && result.runId === runId ? [result] : [];
  });
}

function readResultsByName(runtime: Runtime): ReadonlyMap<string, CellResult> {
  return new Map(
    runtime.messages.flatMap(message => {
      const result = readCellResult(message);
      return result === undefined ? [] : [[result.name, result] as const];
    })
  );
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
