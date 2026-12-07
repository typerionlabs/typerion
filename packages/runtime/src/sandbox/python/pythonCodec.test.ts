import {loadPyodide} from '@typerionlabs/python/pyodide';
import {expect, test} from 'vite-plus/test';

import {createNativeTableScope} from '#/sandbox/nativeTable.ts';
import {revivePickData} from '#/sandbox/pickValue.ts';
import MATPLOTLIB_CHART from '#/sandbox/python/matplotlibChart.py?raw';
import PYTHON_TABLE from '#/sandbox/python/pythonTable.py?raw';
import RUN_CELL from '#/sandbox/python/runCell.py?raw';
import {createReaderFileKey, prepareReaderFileInputs} from '#/sandbox/readerFiles.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {createWorkerLane, readLaneInputs} from '#/sandbox/workerLane.ts';
import type {LaneNotebookFiles} from '#/sandbox/workerLane.ts';

const PYODIDE_TEST_TIMEOUT_MS = 90_000;

/** A run among no notebook files, in the root notebook's folder. */
const NO_NOTEBOOK_FILES: LaneNotebookFiles = {folder: '/notebook', listed: {}, named: []};

test(
  'table schema follows live Python exports and aliases, not retired namespaces or object IDs',
  async () => {
    const python = await loadPyodide();
    python.runPython(MATPLOTLIB_CHART);
    python.runPython(RUN_CELL);
    python.runPython(PYTHON_TABLE);
    python.runPython(`
async def probe_table_ownership(create_file_scope, create_table_scope):
    columns = [{'name': 'n', 'type': 'number', 'hasBlank': False}]
    selected = {'cell.selected': {'language': 'typescript', 'values': {'rows': []},
                                'columnTypes': {'rows': {'columnTypes': columns, 'values': {}}}, 'leftBehind': {}}}
    next_chart_id = 0
    async def run(name, source, inputs=None, live=()):
        nonlocal next_chart_id
        next_chart_id += 1
        table_scope = create_table_scope()
        try:
            return await run_cell(name, 'cell.' + name, source, inputs or {}, list(live), 1, next_chart_id, [], create_file_scope(), table_scope.prepare, None, '/tmp')
        finally:
            table_scope.end()
    def imported(name):
        return {'cell.' + name: {'language': 'python', 'values': {}, 'leftBehind': {}}}

    first = await run('first', "from cell.selected import rows\\nassert type(rows) is list\\n__all__ = ['rows']", selected)
    assert first['exports']['rows'].columnTypes.to_py() == columns
    await run('unused', "from cell.first import rows\\nanswer = 1\\n__all__ = ['answer']", imported('first'), ['cell.first'])
    assert _table_columns_by_cell['cell.unused'] == {}

    await run('held', "from cell.first import rows\\ndef get_rows():\\n    return rows\\n__all__ = ['get_rows']", imported('first'), ['cell.first', 'cell.unused'])
    original = _cell_objects['cell.held']['get_rows']()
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
    await run('deque_holder', "from collections import deque\\nfrom cell.deque_source import rows\\nholder = deque([rows])\\nassert type(holder) is deque\\n__all__ = ['holder']", imported('deque_source'), ['cell.deque_source'])
    deque_rows = _cell_objects['cell.deque_holder']['holder'][0]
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
      createFileScope: typeof createReaderFileKey,
      createTableScope: typeof createNativeTableScope
    ) => Promise<boolean>;
    expect(await probe(createReaderFileKey, createNativeTableScope)).toBe(true);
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
        languageInput: {language: 'python', packages: undefined},
        notebookFiles: NO_NOTEBOOK_FILES,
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
          {name: 'Python', checkInputs: undefined}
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
      {name: 'Python', checkInputs: undefined}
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
        languageInput: {language: 'python', packages: undefined},
        notebookFiles: NO_NOTEBOOK_FILES,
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
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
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
        languageInput: {language: 'python', packages: undefined},
        notebookFiles: NO_NOTEBOOK_FILES,
        pins: {},
        source: "from cell.origin import get_chosen\n__all__ = ['get_chosen']",
        inputs: readLaneInputs(
          {
            'cell.origin': {language: 'python', values: selected.exports, code: selected.code}
          },
          {name: 'Python', checkInputs: undefined}
        )
      });
      if (held.kind !== 'finished') {
        throw new Error(held.error);
      }
      const bridge = {
        cellName: 'bridge',
        generation: 1,
        modulePath: 'cell.bridge',
        languageInput: {language: 'python' as const, packages: undefined},
        notebookFiles: NO_NOTEBOOK_FILES,
        pins: {},
        source: "from cell.holder import get_chosen\noriginal = get_chosen()\n__all__ = ['original']",
        inputs: readLaneInputs(
          {
            'cell.holder': {language: 'python', values: held.exports, code: held.code}
          },
          {name: 'Python', checkInputs: undefined}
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
        languageInput: {language: 'python', packages: undefined},
        notebookFiles: NO_NOTEBOOK_FILES,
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

test(
  'Python preserves open endpoints, timezone-aware dates, XY masks and pick aliases',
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
    const pick = revivePickData({
      kind: 'axis',
      axis: {kind: 'number', channel: 'x', title: 'Value', extent: [0, 10]},
      part: {kind: 'range', range: [2, 5], open: 'end'}
    });
    const start = Date.UTC(2024, 0, 1);
    const end = Date.UTC(2024, 0, 2);
    const dates = [new Date(start), new Date(end)];
    const part = {kind: 'range', range: [start, end], open: 'end'} as const;
    const timePick = revivePickData({
      kind: 'axis',
      axis: {kind: 'time', channel: 'x', title: 'Time', extent: [start, end], isDays: false},
      part
    });
    const dayPick = revivePickData({
      kind: 'axis',
      axis: {kind: 'time', channel: 'x', title: 'Day', extent: [start, end], isDays: true},
      part
    });
    const xy = revivePickData({
      kind: 'xy',
      x: {
        kind: 'axis',
        axis: {kind: 'number', channel: 'x', title: 'x', extent: [0, 10]},
        part: {kind: 'range', range: [2, 5], open: 'end'}
      },
      y: {
        kind: 'axis',
        axis: {kind: 'number', channel: 'y', title: 'y', extent: [0, 10]},
        part: {kind: 'all'}
      }
    });
    const category = revivePickData({
      kind: 'axis',
      axis: {
        kind: 'category',
        channel: 'x',
        title: 'Flag',
        categories: ['true', 'false', '1'],
        isOrdered: false
      },
      part: {kind: 'categories', categories: ['true', '1']}
    });
    const point = (x: unknown) => revivePickData({kind: 'point', isPicked: true, row: {x}, x});
    const numberPoint = point(1);
    const booleanPoint = point(true);
    const datePoint = point(new Date(start));
    const millisecondPoint = point(new Date(1001));
    const cyclicRow: {x: Date; nested: {date: Date}; pick?: unknown} = {
      x: new Date(1001),
      nested: {date: new Date(1001)}
    };
    const cyclicPoint = revivePickData({kind: 'point', isPicked: true, row: cyclicRow, x: cyclicRow.x});
    cyclicRow.pick = cyclicPoint;
    const selfRow: {x: number; self?: unknown} = {x: 7};
    const selfRowPoint = revivePickData({kind: 'point', isPicked: true, row: selfRow, x: 7});
    selfRow.self = selfRow;
    const points = revivePickData({
      kind: 'points',
      rows: [{x: new Date(1001), nested: {date: new Date(1001)}}]
    });
    const unpickedPoint = revivePickData({kind: 'point', isPicked: false, row: undefined, x: undefined});
    const maxTime = 253402300799999;
    const maxTimePick = revivePickData({
      kind: 'axis',
      axis: {kind: 'time', channel: 'x', title: 'Time', extent: [maxTime - 1, maxTime], isDays: false},
      part: {kind: 'range', range: [maxTime - 1, maxTime]}
    });
    const minTime = -62135596800000;
    const minEndpointPick = revivePickData({
      kind: 'axis',
      axis: {kind: 'time', channel: 'x', title: 'Time', extent: [minTime, minTime + 86400000], isDays: false},
      part: {kind: 'range', range: [minTime, minTime + 86400000]}
    });
    const maxEndpointPick = revivePickData({
      kind: 'axis',
      axis: {kind: 'time', channel: 'x', title: 'Time', extent: [maxTime - 86400000, maxTime], isDays: false},
      part: {kind: 'range', range: [maxTime - 86400000, maxTime]}
    });
    try {
      const result = await lane.run({
        cellName: 'picked',
        generation: 1,
        modulePath: 'cell.picked',
        livePaths: [],
        languageInput: {language: 'python', packages: undefined},
        notebookFiles: NO_NOTEBOOK_FILES,
        pins: {},
        source: [
          'import datetime',
          'import pandas as pd',
          'from cell.source import selected, alias, time_pick, day_pick, xy, dates, category, number_point, boolean_point, date_point',
          'from cell.source import ms_point, unpicked_point, max_time_pick, max_date',
          'from cell.source import min_endpoint_pick, max_endpoint_pick',
          'from cell.source import cyclic_point, points',
          'from cell.source import self_row_point',
          'assert self_row_point.row["self"] is self_row_point.row',
          'bad_alias = self_row_point',
          'assert cyclic_point.row["pick"] is cyclic_point',
          'assert cyclic_point.row["nested"]["date"] == cyclic_point.x',
          'assert points.rows[0]["nested"]["date"] == cyclic_point.x',
          'assert selected is alias',
          'assert selected.contains([2, 5]) == [True, False]',
          'assert category.contains([True, False, 1, "1", "True"]) == [True, False, True, True, False]',
          'assert category.contains(pd.Series([True, False])).tolist() == [True, False]',
          'assert category.contains(pd.NA) is False',
          'import numpy as np',
          'assert category.contains(np.array([True, False])).tolist() == [True, False]',
          'assert number_point.contains([1, "1", True, "1.0"]) == [True, True, False, False]',
          'assert number_point.contains(pd.Series([1, "1", True], dtype=object)).tolist() == [True, True, False]',
          'assert number_point.contains(np.array([1, "1", True], dtype=object)).tolist() == [True, True, False]',
          'assert boolean_point.contains([True, 1, "true"]) == [True, False, False]',
          'assert date_point.contains([dates[0], 1704067200000, "1704067200000", dates[1]]) == [True, True, True, False]',
          'assert ms_point.contains([datetime.datetime(1970, 1, 1, 0, 0, 1, 1000, tzinfo=datetime.timezone.utc), 1001, "1001"]) == [True, True, True]',
          'assert not ms_point.contains(datetime.datetime(1, 1, 1, tzinfo=datetime.timezone(datetime.timedelta(hours=1))))',
          'assert ms_point.contains(pd.Series([1001, "1001"], dtype=object)).tolist() == [True, True]',
          'assert ms_point.contains(pd.Series([pd.Timestamp("1970-01-01T00:00:01.001Z"), pd.NaT])).tolist() == [True, False]',
          'assert ms_point.contains(np.array(["1970-01-01T00:00:01.001", "NaT"], dtype="datetime64[ms]")).tolist() == [True, False]',
          'assert ms_point.contains(np.array([[1001, 1002], [1001, 0]])).tolist() == [[True, False], [True, False]]',
          'assert not unpicked_point.contains(np.int64(1))',
          'assert not unpicked_point.contains(pd.Timestamp("1970-01-01"))',
          'assert unpicked_point.contains(np.array([[1, 2], [3, 4]])).tolist() == [[False, False], [False, False]]',
          'assert max_date.microsecond == 999000',
          'assert max_time_pick.contains(max_date)',
          'assert time_pick.range == (datetime.datetime(2024, 1, 1, tzinfo=datetime.timezone.utc), datetime.datetime(2024, 1, 2, tzinfo=datetime.timezone.utc))',
          'assert day_pick.range == (datetime.date(2024, 1, 1), datetime.date(2024, 1, 2))',
          'assert time_pick.contains(dates[0])',
          'assert not time_pick.contains(dates[1])',
          'assert time_pick.contains(dates) == [True, False]',
          'assert time_pick.contains("2024-01-01T00:00:00")',
          'assert not time_pick.contains("2024-01-02T00:00:00")',
          'import polars as pl',
          'naive_frame = pl.DataFrame({"time": [datetime.datetime(2024, 1, 1), datetime.datetime(2024, 1, 1, 23), datetime.datetime(2024, 1, 2)]})',
          'assert naive_frame.select(time_pick.contains(pl.col("time"))).to_series().to_list() == [True, True, False]',
          'assert time_pick.contains(naive_frame["time"]).to_list() == [True, True, False]',
          'aware_frame = pl.DataFrame({"time": [datetime.datetime(2024, 1, 1, 5, 30), datetime.datetime(2024, 1, 2, 4, 30), datetime.datetime(2024, 1, 2, 5, 30)]}).with_columns(pl.col("time").dt.replace_time_zone("Asia/Kolkata"))',
          'assert aware_frame.select(time_pick.contains(pl.col("time"))).to_series().to_list() == [True, True, False]',
          'day_frame = pl.DataFrame({"day": [datetime.date(2024, 1, 1), datetime.date(2024, 1, 2)]})',
          'assert day_frame.select(day_pick.contains(pl.col("day"))).to_series().to_list() == [True, False]',
          'assert day_pick.contains(dates) == [True, False]',
          'assert day_pick.contains(datetime.date(2024, 1, 1))',
          'assert not day_pick.contains(datetime.date(2024, 1, 2))',
          'assert time_pick.contains(pd.Series(dates)).tolist() == [True, False]',
          'assert time_pick.contains(pd.Series([pd.NaT, dates[0], dates[1]], dtype="datetime64[ns, UTC]")).tolist() == [False, True, False]',
          'assert time_pick.contains(pd.Series([pd.NaT, pd.NaT], dtype="datetime64[ns, UTC]")).tolist() == [False, False]',
          'assert time_pick.contains(pd.Series([pd.NaT, dates[0], dates[1]], dtype=object)).tolist() == [False, True, False]',
          'import warnings',
          'with warnings.catch_warnings(record=True) as caught:',
          '    warnings.simplefilter("always")',
          '    assert time_pick.contains(np.array(["2024-01-01T00:00:00.000", "2024-01-02T00:00:00.000", "NaT"], dtype="datetime64[ms]")).tolist() == [True, False, False]',
          'assert not caught, [str(warning.message) for warning in caught]',
          'min_inside = datetime.datetime(1, 1, 1, 12, tzinfo=datetime.timezone(datetime.timedelta(hours=-1)))',
          'max_inside = datetime.datetime(9999, 12, 31, 12, tzinfo=datetime.timezone(datetime.timedelta(hours=1)))',
          'assert min_endpoint_pick.contains(min_inside)',
          'assert max_endpoint_pick.contains(max_inside)',
          'assert min_endpoint_pick.contains([min_inside, datetime.datetime(1, 1, 2, 12, tzinfo=datetime.timezone.utc)]) == [True, False]',
          'assert max_endpoint_pick.contains([max_inside, datetime.datetime(9999, 12, 30, 12, tzinfo=datetime.timezone.utc)]) == [True, False]',
          'assert time_pick.contains(pd.Series(dates).iloc[0])',
          'assert time_pick.contains(pd.NA) is False',
          'assert day_pick.contains(pd.Series(dates)).tolist() == [True, False]',
          'assert xy.contains([2, 5], [3, 4]) == [True, False]',
          'assert xy.contains(2, 3)',
          'assert not xy.contains(5, 3)',
          'assert xy.contains([2, 5], 3) == [True, False]',
          'class InvalidOffset(datetime.tzinfo):',
          '    def utcoffset(self, dt): return datetime.timedelta(days=1)',
          'bad_date = datetime.datetime(2024, 1, 1, tzinfo=InvalidOffset())',
          'native_dates = [datetime.datetime(1970, 1, 1, 0, 0, 0, 999, tzinfo=datetime.timezone.utc), datetime.datetime(1969, 12, 31, 23, 59, 59, 999001), datetime.datetime(1969, 12, 31, 23, 59, 59, 998999), datetime.datetime(1970, 1, 1, 0, 0, 1, 1000), datetime.datetime(1, 1, 1), datetime.datetime(1, 1, 1, tzinfo=datetime.timezone(datetime.timedelta(hours=1))), datetime.datetime(9999, 12, 31, 23, 59, 59, 999000), datetime.datetime(9999, 12, 31, 23, 59, 59, 999000, tzinfo=datetime.timezone(datetime.timedelta(hours=-1))), pd.Timestamp("1970-01-01T00:00:01.001Z")]',
          'missing_pandas = pd.NaT',
          'missing_numpy = np.datetime64("NaT")',
          'missing_series = pd.Series([pd.NaT], dtype="datetime64[ms]")',
          'missing_array = np.array(["NaT"], dtype="datetime64[ms]")',
          "__all__ = ['selected', 'self_row_point', 'bad_alias', 'bad_date', 'alias', 'ms_point', 'cyclic_point', 'points', 'native_dates', 'missing_pandas', 'missing_numpy', 'missing_series', 'missing_array']"
        ].join('\n'),
        inputs: readLaneInputs(
          {
            'cell.source': {
              language: 'typescript',
              values: {
                selected: pick,
                alias: pick,
                time_pick: timePick,
                day_pick: dayPick,
                xy,
                dates,
                category,
                number_point: numberPoint,
                boolean_point: booleanPoint,
                date_point: datePoint,
                ms_point: millisecondPoint,
                cyclic_point: cyclicPoint,
                self_row_point: selfRowPoint,
                points,
                unpicked_point: unpickedPoint,
                max_time_pick: maxTimePick,
                min_endpoint_pick: minEndpointPick,
                max_endpoint_pick: maxEndpointPick,
                max_date: new Date(maxTime)
              },
              code: {}
            }
          },
          {name: 'Python', checkInputs: undefined}
        )
      });
      if (result.kind !== 'finished') {
        throw new Error(result.error);
      }
      expect(result.exports.selected).toBe(result.exports.alias);
      expect(result.exports).not.toHaveProperty('self_row_point');
      expect(result.exports).not.toHaveProperty('bad_alias');
      expect(result.exports).not.toHaveProperty('bad_date');
      expect(result.code).toMatchObject({
        self_row_point: expect.any(String),
        bad_alias: expect.any(String),
        bad_date: expect.any(String)
      });
      const returned = result.exports.selected;
      if (
        typeof returned !== 'object' ||
        returned === null ||
        !('contains' in returned) ||
        typeof returned.contains !== 'function'
      ) {
        throw new Error('The returned pick has no contains method.');
      }
      expect(returned.contains(2)).toBe(true);
      expect(returned.contains(5)).toBe(false);
      const returnedPoint = result.exports.ms_point as {
        x: Date;
        row: {x: Date};
        contains: (value: Date) => boolean;
      };
      expect(returnedPoint.x.getTime()).toBe(1001);
      expect(returnedPoint.row.x.getTime()).toBe(1001);
      expect(returnedPoint.contains(new Date(1001))).toBe(true);
      expect(returnedPoint.contains(new Date(1000))).toBe(false);
      const returnedCycle = result.exports.cyclic_point as {
        x: Date;
        row: {pick: unknown; nested: {date: Date}};
        contains: (value: Date) => boolean;
      };
      expect(returnedCycle.row.pick).toBe(returnedCycle);
      expect(returnedCycle.row.nested.date.getTime()).toBe(1001);
      expect(returnedCycle.contains(new Date(1001))).toBe(true);
      const returnedPoints = result.exports.points as {rows: {x: Date; nested: {date: Date}}[]};
      expect(returnedPoints.rows[0]!.x.getTime()).toBe(1001);
      expect(returnedPoints.rows[0]!.nested.date.getTime()).toBe(1001);
      expect((result.exports.native_dates as Date[]).map(date => date.getTime())).toEqual([
        0, 0, -1, 1001, -62135596800000, -62135600400000, 253402300799999, 253402304399999, 1001
      ]);
      expect(result.exports.missing_pandas).toBeNull();
      expect(result.exports.missing_numpy).toBeNull();
      expect(result.exports.missing_series).toEqual([null]);
      expect(result.exports.missing_array).toEqual([null]);
    } finally {
      worker.terminate();
    }
  },
  PYODIDE_TEST_TIMEOUT_MS
);
