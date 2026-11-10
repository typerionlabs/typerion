import {loadPyodide} from '@typerionlabs/python/pyodide';
import {expect, test} from 'vite-plus/test';

import MATPLOTLIB_CHART from '#/sandbox/python/matplotlibChart.py?raw';
import RUN_CELL from '#/sandbox/python/runCell.py?raw';
import {createReaderFileKey, prepareReaderFileInputs} from '#/sandbox/readerFiles.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {createWorkerLane, readLaneInputs} from '#/sandbox/workerLane.ts';

const PYODIDE_TEST_TIMEOUT_MS = 90_000;

test(
  'table schema follows live Python exports and aliases, not retired namespaces or object IDs',
  async () => {
    const python = await loadPyodide();
    python.runPython(MATPLOTLIB_CHART);
    python.runPython(RUN_CELL);
    python.runPython(`
async def probe_table_ownership(create_file_scope):
    columns = [{'name': 'n', 'type': 'number', 'hasBlank': False}]
    selected = {'cell.selected': {'language': 'typescript', 'values': {'rows': []},
                                'columnTypes': {'rows': {'columnTypes': columns, 'values': {}}}, 'leftBehind': {}}}
    next_chart_id = 0
    async def run(name, source, inputs=None, live=()):
        nonlocal next_chart_id
        next_chart_id += 1
        return await run_cell(name, 'cell.' + name, source, inputs or {}, list(live), 1, next_chart_id, [], create_file_scope())
    def imported(name):
        return {'cell.' + name: {'language': 'python', 'values': {}, 'leftBehind': {}}}

    first = await run('first', "from cell.selected import rows\\nassert type(rows) is list\\n__all__ = ['rows']", selected)
    assert first['exports']['rows'].columnTypes.to_py() == columns
    original = _cell_objects['cell.first']['rows']
    assert type(original) is list
    await run('unused', "from cell.first import rows\\nanswer = 1\\n__all__ = ['answer']", imported('first'), ['cell.first'])
    assert _table_columns_by_cell['cell.unused'] == {}

    await run('held', "from cell.first import rows\\ndef get_rows():\\n    return rows\\n__all__ = ['get_rows']", imported('first'), ['cell.first', 'cell.unused'])
    assert _cell_objects['cell.held']['get_rows']() is original
    drop_cell('first', 'cell.first', 1)
    assert 'cell.first' not in _table_columns_by_cell
    bridge = await run('bridge', "from cell.held import get_rows\\nrows = get_rows()\\n__all__ = ['rows']", imported('held'), ['cell.held'])
    assert _cell_objects['cell.bridge']['rows'] is original
    assert bridge['exports']['rows'].columnTypes.to_py() == columns

    failed = await run('failed', "from cell.bridge import rows\\nraise ValueError('expected')", imported('bridge'), ['cell.held', 'cell.bridge'])
    assert 'error' in failed
    assert 'cell.failed' not in _table_columns_by_cell
    reused = await run('first', "rows = []\\n__all__ = ['rows']", live=['cell.held', 'cell.bridge'])
    assert _cell_objects['cell.first']['rows'] is not original
    assert _find_table_columns(_cell_objects['cell.first']['rows']) is None
    assert _table_columns_by_cell['cell.first'] == {}
    assert 'rows' in reused['exports']

    await run('bridge', "rows = []\\n__all__ = ['rows']", live=['cell.held', 'cell.bridge', 'cell.first'])
    assert _table_columns_by_cell['cell.bridge'] == {}
    assert _find_table_columns(original) == columns
    drop_cell('held', 'cell.held', 1)
    assert _find_table_columns(original) is None
    assert all(not tables for tables in _table_columns_by_cell.values())

    await run('slot_source', "from cell.selected import rows\\n__all__ = ['rows']", selected)
    await run('slot_holder', "from cell.slot_source import rows\\nclass Holder:\\n    __slots__ = ('rows',)\\nholder = Holder()\\nholder.rows = rows\\n__all__ = ['holder']", imported('slot_source'), ['cell.slot_source'])
    held_rows = _cell_objects['cell.slot_holder']['holder'].rows
    drop_cell('slot_source', 'cell.slot_source', 1)
    assert type(held_rows) is list
    assert _find_table_columns(held_rows) == columns
    drop_cell('slot_holder', 'cell.slot_holder', 1)
    assert _find_table_columns(held_rows) is None

    await run('deque_source', "from cell.selected import rows\\n__all__ = ['rows']", selected)
    deque_rows = _cell_objects['cell.deque_source']['rows']
    await run('deque_holder', "from collections import deque\\nfrom cell.deque_source import rows\\nholder = deque([rows])\\nassert type(holder) is deque\\n__all__ = ['holder']", imported('deque_source'), ['cell.deque_source'])
    await run('registry', "import __main__\\nfrom collections import deque\\nholder = deque([__main__._table_columns_by_cell])\\n__all__ = ['holder']", imported('deque_source'), ['cell.deque_source', 'cell.deque_holder'])
    assert _table_columns_by_cell['cell.registry'] == {}
    drop_cell('deque_source', 'cell.deque_source', 1)
    deque_bridge = await run('deque_bridge', "from cell.deque_holder import holder\\nrows = holder[0]\\nassert type(rows) is list\\n__all__ = ['rows']", imported('deque_holder'), ['cell.deque_holder', 'cell.registry'])
    assert _cell_objects['cell.deque_bridge']['rows'] is deque_rows
    assert deque_bridge['exports']['rows'].columnTypes.to_py() == columns
    drop_cell('deque_holder', 'cell.deque_holder', 1)
    drop_cell('registry', 'cell.registry', 1)
    drop_cell('deque_bridge', 'cell.deque_bridge', 1)
    assert _find_table_columns(deque_rows) is None

    class PoisonIterator:
        def __iter__(self):
            raise AssertionError('Schema retention must not execute authored iterators.')
    poison = PoisonIterator()
    poison.rows = deque_rows
    _table_columns_by_cell['cell.poison'] = {id(deque_rows): (deque_rows, columns)}
    _retain_table_columns('cell.poison', {'holder': poison})
    assert _find_table_columns(deque_rows) == columns
    drop_cell('poison', 'cell.poison', 1)
    assert _find_table_columns(deque_rows) is None
    return True
`);
    // Pyodide exposes the function defined by the runner as a callable Python proxy.
    const probe = python.globals.get('probe_table_ownership') as (
      createFileScope: typeof createReaderFileKey
    ) => Promise<boolean>;
    expect(await probe(createReaderFileKey)).toBe(true);
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'nested tables keep schema through real Python worker input sidecars and result cloning',
  async () => {
    const inner = attachTableColumns([], [{name: 'day', type: 'date', hasBlank: false}]);
    const rows = attachTableColumns([{nested: inner}], [{name: 'nested', type: 'other', hasBlank: false}]);
    const mapOnlyRows = attachTableColumns([], [{name: 'flag', type: 'boolean', hasBlank: false}]);
    const lookup = new Map<unknown, unknown>([
      [7, rows],
      ['only', mapOnlyRows]
    ]);
    const worker = new Worker(new URL('./pythonWorker.ts', import.meta.url), {type: 'module'});
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Python',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    try {
      const result = await lane.run({
        cellName: 'nested',
        generation: 1,
        modulePath: 'cell.nested',
        livePaths: [],
        rInputOrigins: [],
        pins: {},
        source: [
          'from cell.source import rows, lookup',
          'assert lookup[7] is rows',
          'assert type(rows) is list',
          "inner = rows[0]['nested']",
          'assert type(inner) is list',
          "map_only = lookup['only']",
          'assert type(map_only) is list',
          "__all__ = ['rows', 'inner', 'map_only']"
        ].join('\n'),
        inputs: readLaneInputs(
          {'cell.source': {language: 'typescript', values: {rows, lookup}, code: {}}},
          'Python'
        )
      });
      if (result.kind !== 'finished') {
        throw new Error(result.error);
      }
      const returned = result.exports.inner;
      if (!Array.isArray(returned)) {
        throw new Error('Python must export the nested builtin list as rows.');
      }
      expect(readTableColumns(returned)).toEqual([{name: 'day', type: 'date', hasBlank: false}]);
      expect(Object.keys(returned)).toEqual([]);
      expect(Object.keys(rows)).toEqual(['0']);
      expect(Object.keys(inner)).toEqual([]);
      const mapOnly = result.exports.map_only;
      if (!Array.isArray(mapOnly)) {
        throw new Error('Python must preserve Map-held table rows as builtin lists.');
      }
      expect(readTableColumns(mapOnly)).toEqual([{name: 'flag', type: 'boolean', hasBlank: false}]);
      expect(Object.keys(mapOnly)).toEqual([]);
      expect(Object.keys(mapOnlyRows)).toEqual([]);
    } finally {
      worker.terminate();
    }
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'shared native capture preserves aliases beside an individually refused export',
  async () => {
    const shared = {value: 41};
    const lookup = new Map([[7, shared]]);
    const refused = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('This export cannot be captured.');
        }
      }
    );
    const inputs = readLaneInputs(
      {'cell.source': {language: 'typescript', values: {shared, lookup, refused}, code: {}}},
      'Python'
    );
    expect(inputs['cell.source']?.leftBehind).toEqual({refused: expect.any(String)});
    const worker = new Worker(new URL('./pythonWorker.ts', import.meta.url), {type: 'module'});
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Python',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    try {
      const result = await lane.run({
        cellName: 'alias',
        generation: 1,
        modulePath: 'cell.alias',
        livePaths: [],
        rInputOrigins: [],
        pins: {},
        source: [
          'from cell.source import shared, lookup',
          'assert lookup[7] is shared',
          "total = shared['value'] + 1",
          "__all__ = ['total']"
        ].join('\n'),
        inputs
      });
      if (result.kind !== 'finished') {
        throw new Error(result.error);
      }
      expect(result.exports.total).toBe(42);
    } finally {
      worker.terminate();
    }
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'a retained Python helper cannot return an original File after its staging owner retires',
  async () => {
    const worker = new Worker(new URL('./pythonWorker.ts', import.meta.url), {type: 'module'});
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Python',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    const origin = {
      cellName: 'origin',
      generation: 1,
      modulePath: 'cell.origin',
      livePaths: [],
      rInputOrigins: [],
      pins: {},
      inputs: {},
      source: [
        'import typerion.input as ui',
        "chosen = ui.file(label='Original')",
        "if chosen is None: raise ValueError('Choose an original file.')",
        'def get_chosen(value=chosen): return value',
        "__all__ = ['get_chosen']"
      ].join('\n')
    };
    try {
      const empty = await lane.run(origin);
      const chooser = empty.fileControls?.[0];
      if (chooser === undefined) {
        throw new Error('The real Python body did not declare its empty file chooser.');
      }
      const bytes = [0, 255, 13];
      const prepared = prepareReaderFileInputs(
        {},
        [
          {
            kind: 'file',
            id: chooser.id,
            label: chooser.label,
            exportName: chooser.exportName,
            value: {
              key: chooser.key,
              revision: chooser.revision + 1,
              files: [new File([new Uint8Array(bytes)], 'notes.bin', {type: 'application/octet-stream'})]
            }
          }
        ],
        'python'
      );
      const selected = await lane.run({
        ...origin,
        fileControls: prepared.controls,
        fileReferences: prepared.references,
        inputFileReferences: prepared.inputReferences,
        fileOccurrences: prepared.occurrences
      });
      if (selected.kind !== 'finished') {
        throw new Error(selected.error);
      }
      const held = await lane.run({
        cellName: 'holder',
        generation: 1,
        modulePath: 'cell.holder',
        livePaths: ['cell.origin'],
        rInputOrigins: [],
        pins: {},
        source: "from cell.origin import get_chosen\n__all__ = ['get_chosen']",
        inputs: readLaneInputs(
          {
            'cell.origin': {language: 'python', values: selected.exports, code: selected.code}
          },
          'Python'
        )
      });
      if (held.kind !== 'finished') {
        throw new Error(held.error);
      }
      const bridge = {
        cellName: 'bridge',
        generation: 1,
        modulePath: 'cell.bridge',
        rInputOrigins: [],
        pins: {},
        source: "from cell.holder import get_chosen\noriginal = get_chosen()\n__all__ = ['original']",
        inputs: readLaneInputs(
          {
            'cell.holder': {language: 'python', values: held.exports, code: held.code}
          },
          'Python'
        )
      };
      const live = await lane.run({...bridge, livePaths: ['cell.origin', 'cell.holder']});
      if (live.kind !== 'finished' || !(live.exports.original instanceof File)) {
        throw new Error('The retained helper did not return its live original browser File.');
      }
      expect(Array.from(new Uint8Array(await live.exports.original.arrayBuffer()))).toEqual(bytes);
      lane.dropCell('origin', 'cell.origin');
      const retired = await lane.run({...bridge, livePaths: ['cell.holder']});
      expect(retired.kind).toBe('failed');
    } finally {
      worker.terminate();
    }
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'pandas column metadata names the same Boolean key that its exported rows hold',
  async () => {
    const worker = new Worker(new URL('./pythonWorker.ts', import.meta.url), {type: 'module'});
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Python',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    try {
      const result = await lane.run({
        cellName: 'frame',
        generation: 1,
        modulePath: 'cell.frame',
        livePaths: [],
        rInputOrigins: [],
        pins: {},
        source: "import pandas as pd\nframe = pd.DataFrame({False: [42]})\n__all__ = ['frame']",
        inputs: {}
      });
      if (result.kind !== 'finished') {
        throw new Error(result.error);
      }
      const rows = result.exports.frame;
      if (!Array.isArray(rows)) {
        throw new Error('A pandas frame must export its plain row array.');
      }
      expect(rows).toEqual([{false: 42}]);
      const columns = readTableColumns(rows);
      expect(columns).toEqual([{name: 'false', type: 'number', hasBlank: false}]);
      expect(rows[0]?.[columns?.[0]?.name ?? '']).toBe(42);
    } finally {
      worker.terminate();
    }
  },
  PYODIDE_TEST_TIMEOUT_MS
);
