import {loadPyodide} from '@typerionlabs/python/pyodide';
import type {Pyodide} from '@typerionlabs/python/pyodide';
import {beforeAll, expect, test} from 'vite-plus/test';

import RUN_CELL from '#/sandbox/python/runCell.py?raw';

/*
 * Constants.
 */

const PYTHON_READY_MS = 180_000;
const interpreter: {python?: Pyodide} = {};

/*
 * Tests.
 */

beforeAll(async () => {
  const python = await loadPyodide();
  await python.loadPackage(['numpy', 'pandas']);
  python.runPython(RUN_CELL);
  interpreter.python = python;
}, PYTHON_READY_MS);

test('native imports isolate nested data, cycles, dataclasses, and aliases across module paths', () => {
  runProbe(`
from dataclasses import dataclass
@dataclass(slots=True, frozen=True)
class Record:
    rows: list

rows = [{'n': 1}]
loop = []
wrapped = (loop,)
loop.append(wrapped)
record = Record(rows)
source = {'rows': rows, 'again': rows, 'wrapped': wrapped, 'record': record,
          'set': {1, 2}, 'frozen': frozenset({3}), 'bytes': bytearray(b'ab')}
_cell_objects['cell.owner'] = source
inputs = {
    'cell.owner': {'language': 'python', 'values': {}, 'leftBehind': {}},
    'typerion.example.values': {'language': 'python', 'modulePath': 'cell.owner', 'values': {}, 'leftBehind': {}}
}
_share_all(inputs)
from cell.owner import rows as private, again, wrapped as private_loop, record as private_record
from typerion.example.values import rows as notebook_rows
assert private is again is notebook_rows is private_record.rows
assert private_loop[0][0] is private_loop
private[0]['n'] = 9
import cell.owner as imported
imported.set.add(4)
imported.bytes[0] = 120
assert rows == [{'n': 1}]
assert source['set'] == {1, 2}
assert source['bytes'] == b'ab'
_share_all(inputs)
from cell.owner import rows as fresh
assert fresh == [{'n': 1}]
`);
});

test('NumPy copies detach overlapping views and recursively isolate object and structured arrays', () => {
  runProbe(`
import numpy as np
whole = np.arange(6)
view = whole[1::2]
objects = np.empty(2, dtype=object)
shared = [1]
objects[:] = [shared, shared]
structured = np.empty(1, dtype=[('n', 'i4'), ('data', object)])
structured['n'] = 1
structured['data'][0] = shared
cyclic = np.empty(1, dtype=object)
cyclic[0] = cyclic
_cell_objects['cell.arrays'] = {'whole': whole, 'view': view, 'alias': view, 'objects': objects,
                              'structured': structured, 'shared': shared, 'cyclic': cyclic}
_share_all({'cell.arrays': {'language': 'python', 'values': {}, 'leftBehind': {}}})
import cell.arrays as private
assert private.view is private.alias
assert not np.shares_memory(private.whole, private.view)
assert private.cyclic[0] is private.cyclic
private.view[0] = 90
private.whole[0] = 80
private.objects[0].append(2)
private.structured['n'][0] = 9
assert private.objects[0] is private.objects[1] is private.structured['data'][0] is private.shared
assert whole.tolist() == list(range(6))
assert view.tolist() == [1, 3, 5]
assert shared == [1]
assert structured['n'][0] == 1
`);
});

test('pandas isolates numeric buffers, nested object cells, axes, attrs, and Series', () => {
  runProbe(`
import pandas as pd
import numpy as np
shared = [1]
frame = pd.DataFrame({'n': [1, 2], 'data': [shared, shared]}, index=pd.Index([10, 20], name='row'))
frame.attrs['data'] = shared
series = pd.Series([shared, shared], name='nested')
numeric = pd.Series([1, 2])
nullable = pd.Series([1, None], dtype='Int64')
frame.columns.name = 'column'
_cell_objects['cell.frames'] = {'frame': frame, 'series': series, 'numeric': numeric,
                              'nullable': nullable, 'shared': shared, 'attrs': frame.attrs}
_share_all({'cell.frames': {'language': 'python', 'values': {}, 'leftBehind': {}}})
import cell.frames as private
private.frame.loc[10, 'n'] = 8
private.frame.iloc[0, 1].append(2)
assert private.attrs is private.frame.attrs
assert private.frame.iloc[0, 1] is private.series.iloc[0] is private.frame.attrs['data'] is private.shared
private.frame.index.name = 'changed'
private.frame.columns.name = 'changed'
private.numeric.iloc[0] = 9
buffer = private.numeric.to_numpy(copy=False)
buffer.flags.writeable = True
buffer[1] = 8
private.nullable.iloc[0] = 9
assert frame['n'].tolist() == [1, 2]
assert shared == [1]
assert frame.index.name == 'row' and frame.columns.name == 'column'
private_index = private.frame.index.to_numpy(copy=False)
private_index.flags.writeable = True
private_index[0] = 99
assert frame.index.tolist() == [10, 20]
assert numeric.tolist() == [1, 2]
assert nullable.iloc[0] == 1 and pd.isna(nullable.iloc[1])
assert private.series.name == 'nested'
assert private.nullable.dtype == nullable.dtype
`);
});

test('import limits reject supported data rather than sharing it, and read-only writes explain the rule', () => {
  runProbe(`
import numpy as np
limits = (_IMPORT_MAX_CONTAINERS, _IMPORT_MAX_ITEMS, _IMPORT_MAX_BYTES)
try:
    for setting, value, limit in [('_IMPORT_MAX_CONTAINERS', [[[]]], 2),
                                  ('_IMPORT_MAX_ITEMS', [1, 2, 3], 2),
                                  ('_IMPORT_MAX_BYTES', np.arange(3), 8)]:
        globals()[setting] = limit
        try:
            _copy_import(value, {}, [0, 0, 0])
        except _CellError as error:
            assert 'Share a smaller result.' in str(error)
        else:
            raise AssertionError('Oversized native data must not be handed through.')
        _IMPORT_MAX_CONTAINERS, _IMPORT_MAX_ITEMS, _IMPORT_MAX_BYTES = limits
finally:
    _IMPORT_MAX_CONTAINERS, _IMPORT_MAX_ITEMS, _IMPORT_MAX_BYTES = limits
readonly = np.arange(2)
readonly.flags.writeable = False
try:
    readonly[0] = 3
except ValueError as error:
    text = _format(error)
    assert 'Imported values belong to the cell that made them. Copy the value to change it.' in text
else:
    raise AssertionError('The attempted write must fail.')
`);
});

test('opaque exports stay usable without executing authored copy hooks', () => {
  runProbe(`
class Capability:
    def __deepcopy__(self, memo):
        raise AssertionError('Do not execute an authored copy hook.')
    def read(self):
        return 42
capability = Capability()
def advance():
    return 43
values = {'capability': capability, 'advance': advance}
private = _copy_import(values, {}, [0, 0, 0])
assert private['capability'].read() == 42
assert private['advance']() == 43
`);
});

/*
 * Helpers.
 */

/** @sideEffect Executes ownership assertions in the live notebook interpreter. */
function runProbe(source: string): void {
  const python = interpreter.python;
  if (python === undefined) {
    throw new Error('The Python interpreter has not started.');
  }
  expect(python.runPython(`${source}\nTrue`)).toBe(true);
}
