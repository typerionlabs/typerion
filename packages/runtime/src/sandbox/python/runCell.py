"""Runs Python cells in Pyodide.

Each cell runs in a namespace of its own. Other cells import it as `cell.<name>`, a module holding only
the names its `__all__` lists, so a cell shares nothing it did not list. A traceback keeps only cells'
own lines, so an error reads as the notebook's, never Pyodide's.
"""

import ast
import asyncio
import builtins
import contextvars
import dataclasses
import datetime
import functools
import gc
import importlib
import importlib.util
import io
import inspect
import itertools
import os
import re
import sys
import traceback
import types

from pyodide.code import eval_code_async, run_js
from pyodide.ffi import JsException, JsProxy, jsnull, to_js

import js

_CELL_PACKAGE = 'cell'

_CELL_FILE_PREFIX = 'cell:'

_SHARE_HINTS = {
    'python': "Add a name to that cell's __all__ to share it.",
    'typescript': 'Export a name from that cell to share it.',
    'r': "Mark a name #' @export in that cell to share it.",
}

# The most of a bad `__all__` an error repeats.
_MAX_SHOWN = 200

# The cell whose code is running, which every task it starts inherits, so its printing stays its own.
_running_cell = contextvars.ContextVar('typerion_running_cell', default=None)
_running_generation = contextvars.ContextVar('typerion_running_generation', default=None)

# Native exports retain their types. Each reader gets its own supported data graph at import.
# A Python importer reads the live object as of its own run: plain data, arrays and frames are
# private copies it may change, while functions, classes and other objects are the producer's own.
# It may not rely on a value having a JavaScript form, which is built only for other languages.
_cell_objects = {}

# Each live namespace owns its table metadata and list references, preventing object-ID reuse.
_table_columns_by_cell = {}
_schema_owner = contextvars.ContextVar('typerion_schema_owner', default=None)

# What each imported cell shares, by module: its language, and the names it left behind since they have
# no Python form, such as a TypeScript function. An import of a name that isn't there says why.
_imported = {}

# The modules made for imported notebooks, such as `typerion.lab.fits`, which each run makes afresh.
_notebook_modules = set()

# The HTTP modules pyodide_http has routed through the browser in this interpreter.
_http_patched = set()

# The path Python's `open` last opened, and whether only to read it. A write to a missing folder
# raises the same `FileNotFoundError` as a read of a missing file, and only a read gets the notebook's
# sentence for it.
_last_open = {'path': None, 'is_read': False}

_WRITE_MODES = frozenset('wax+')

# `/data` is the running cell's notebook's `data/` folder by an absolute path. It's linked again before
# each run, so a cell that removed it never breaks the next. Only a link of our own is replaced: a
# `/data` the author made, such as a folder of their own, wins in this interpreter.
_DATA_LINK = '/data'

# The folders a link of our own points at: the root notebook's `data/`, or an imported notebook's,
# whose folder is named for its address, as `typerion:milo/stars` names `/notebooks/typerion/milo/stars`.
_OWN_DATA_FOLDER = re.compile(r'/notebook/data|/notebooks/typerion/@?[a-z][a-z0-9-]*/[a-z][a-z0-9-]*/data')

_DATA_FOLDER = 'data'

_OPEN_MODE = 'mode'

_READ_MODE = 'r'

# Bound recursive Python work separately from native buffer copies, which do not visit each scalar.
_IMPORT_MAX_CONTAINERS = 100_000
_IMPORT_MAX_ITEMS = 500_000
_IMPORT_MAX_BYTES = 128 * 1024 * 1024
_IMPORT_LIMIT_MESSAGE = (
    'This cell imports too much Python data to copy safely '
    '(100,000 containers, 500,000 items, or 128 MiB of native buffers). Share a smaller result.'
)
_OWNERSHIP_MESSAGE = 'Imported values belong to the cell that made them. Copy the value to change it.'

# A long shared sequence or frame stays Python until a cell in another language imports it, which
# `share_values` then builds whole. Until then the page reads its first items, as many as the value
# inspector lists, which also give its preview and column names.
_PREVIEW_ITEMS = 100

# Words a read of a web address that got no answer, as every language words it. The Worker sets it.
_describe_unread = [None]

# How long a fetch may wait for its response to start, in seconds. The Worker sets it.
_url_answer_bound_s = [None]

# Runs a fetch to its outcome in JavaScript, a response or a failure's name and message, so no rejection
# has to cross into Python, and hands back an `abort` that frees its connection. The fetch keeps the
# signal it was given. Where `AbortSignal.any` is missing, as in Safari before 17.4 by its release
# notes, that signal alone goes to the fetch, so an abort ends the wait but leaves the connection to
# the browser. Only the name and message cross, so
# the error Python raises carries no `js_error`, which nothing on this path reads.
_SETTLED_FETCH = '''(fetch) => (request, options) => {
  const bound = new AbortController();
  const given = options?.signal;
  const signal = given && AbortSignal.any ? AbortSignal.any([given, bound.signal]) : (given ?? bound.signal);
  const settled = fetch(request, {...options, signal}).then(
    response => ({response, failure: undefined, message: undefined}),
    error => ({response: undefined, failure: String(error?.name ?? 'Error'), message: String(error?.message ?? error)})
  );
  return {settled, abort: () => bound.abort()};
}'''

# What each browser's fetch says when no response came at all. The Worker sets it.
_network_failure_messages = [frozenset()]

# Hears each line a cell prints, with the cell and how loud the line is. The Worker sets it.
_printer = [lambda cell, generation, level, text: None]

_reader_files = contextvars.ContextVar('typerion_reader_files', default=None)
_reader_value = [None]
_reader_key = [None]
_make_pick = [None]


def _library(value):
    module = type(value).__module__.split('.')[0]
    return module if module in ('polars', 'pandas', 'numpy') else None


def _all(value, flag):
    library = _library(value)
    if library == 'polars':
        import polars as pl
        return pl.lit(flag) if type(value).__name__ == 'Expr' else pl.Series([flag] * len(value))
    if library == 'pandas' and hasattr(value, 'index'):
        import pandas as pd
        return pd.Series(flag, index=value.index)
    if library == 'numpy' and hasattr(value, 'shape') and value.shape:
        import numpy as np
        return np.full(value.shape, flag)
    if isinstance(value, list):
        return [flag] * len(value)
    return flag



def _category_text(value):
    if _library(value) == 'numpy' and hasattr(value, 'item'):
        return _category_text(value.item())
    if isinstance(value, bool):
        return 'true' if value else 'false'
    if value is None:
        return 'null'
    if isinstance(value, (int, float)):
        return str(js.String(value))
    return str(value)


def _category_in(value, categories):
    names = {_category_text(category) for category in categories}
    library = _library(value)
    if library == 'polars':
        import polars as pl
        return value.map_batches(
            lambda series: series.map_elements(lambda item: _category_text(item) in names, return_dtype=pl.Boolean, skip_nulls=False),
            return_dtype=pl.Boolean,
        ) if type(value).__name__ == 'Expr' else value.map_elements(
            lambda item: _category_text(item) in names, return_dtype=pl.Boolean, skip_nulls=False
        )
    if library == 'pandas' and hasattr(value, 'map'):
        return value.map(lambda item: _category_text(item) in names)
    if library == 'numpy':
        import numpy as np
        return np.vectorize(lambda item: _category_text(item) in names, otypes=[bool])(value)
    if isinstance(value, list):
        return [_category_text(item) in names for item in value]
    return _category_text(value) in names

def _datetime_microseconds(moment):
    aware = datetime.datetime(
        moment.year, moment.month, moment.day, moment.hour, moment.minute, moment.second,
        moment.microsecond, tzinfo=moment.tzinfo if moment.tzinfo is not None else datetime.timezone.utc, fold=moment.fold,
    )
    delta = aware - datetime.datetime(1970, 1, 1, tzinfo=datetime.timezone.utc)
    return (delta.days * 86400 + delta.seconds) * 1000000 + delta.microseconds


def _point_same(value, picked):
    if value is None and isinstance(picked, (datetime.date, datetime.datetime)):
        return False
    if _library(value) == 'pandas':
        import pandas as pd
        if pd.isna(value):
            return False
    if type(value).__name__ == 'datetime64':
        value = value.astype('datetime64[us]').item()
    if _library(value) == 'numpy' and hasattr(value, 'item'):
        value = value.item()
    if value is None and isinstance(picked, (datetime.date, datetime.datetime)):
        return False
    if isinstance(value, (datetime.date, datetime.datetime)) or isinstance(picked, (datetime.date, datetime.datetime)):
        def moment(item):
            if isinstance(item, datetime.date):
                if not isinstance(item, datetime.datetime):
                    item = datetime.datetime(item.year, item.month, item.day)
                return _datetime_microseconds(item) / 1000
            try:
                return float(js.Number(item))
            except (TypeError, ValueError):
                return float('nan')
        return moment(value) == moment(picked)
    if isinstance(value, bool) or isinstance(picked, bool):
        return isinstance(value, bool) and isinstance(picked, bool) and value == picked
    if isinstance(value, (str, int, float)) and isinstance(picked, (str, int, float)):
        return value == picked or _category_text(value) == _category_text(picked)
    return value is picked


def _point_in(value, picked):
    library = _library(value)
    if library == 'polars':
        import polars as pl
        return value.map_batches(
            lambda series: series.map_elements(lambda item: _point_same(item, picked), return_dtype=pl.Boolean, skip_nulls=False),
            return_dtype=pl.Boolean,
        ) if type(value).__name__ == 'Expr' else value.map_elements(
            lambda item: _point_same(item, picked), return_dtype=pl.Boolean, skip_nulls=False
        )
    if library == 'pandas':
        return value.map(lambda item: _point_same(item, picked)) if hasattr(value, 'map') else _point_same(value, picked)
    if library == 'numpy':
        import numpy as np
        if value.ndim == 0:
            return _point_same(value[()], picked)
        return np.fromiter((_point_same(value[index], picked) for index in np.ndindex(value.shape)), dtype=bool).reshape(value.shape)
    if isinstance(value, list):
        return [_point_same(item, picked) for item in value]
    return _point_same(value, picked)


def _between(value, low, high, open_end):
    if _library(value) == 'pandas':
        import pandas as pd
        if not isinstance(value, pd.Series) and pd.isna(value):
            return False
    if _library(value) == 'pandas' and isinstance(value, pd.Series) and getattr(value.dtype, 'tz', None) is not None:
        sample = datetime.datetime(1970, 1, 1, tzinfo=datetime.timezone.utc)
    else:
        sample = _sample(value)
    low, high = _like(sample, low), _like(sample, high)
    closed = {'start': 'right', 'end': 'left'}.get(open_end, 'both')
    library = _library(value)
    if library == 'polars':
        if type(value).__name__ == 'Expr' and isinstance(low, datetime.datetime):
            # An expression has no sample dtype, so normalize its timestamp column to UTC.
            value = value.dt.convert_time_zone('UTC')
        return value.is_between(low, high, closed=closed)
    if library == 'pandas':
        import pandas as pd
        if isinstance(value, pd.Series):
            return value.between(low, high, inclusive=closed)
    def check(item):
        after = item > low if open_end == 'start' else item >= low
        before = item < high if open_end == 'end' else item <= high
        return after & before
    if isinstance(value, list):
        return [bool(check(item)) for item in value]
    if library == 'pandas':
        return bool(check(value))
    return check(value)


def _sample(value):
    if type(value).__name__ == 'Expr':
        return None
    try:
        for item in value:
            if item is None:
                continue
            if _library(item) == 'pandas':
                import pandas as pd
                if pd.isna(item):
                    continue
            return item
    except TypeError:
        return value
    return None


def _like(sample, bound):
    """Keeps public UTC bounds intact while matching the sample's comparison type."""
    if not isinstance(bound, (datetime.date, datetime.datetime)):
        return bound
    if isinstance(sample, str):
        moment = bound.replace(tzinfo=None) if isinstance(bound, datetime.datetime) else bound
        return moment.isoformat()
    if isinstance(sample, datetime.datetime):
        moment = bound if isinstance(bound, datetime.datetime) else datetime.datetime(bound.year, bound.month, bound.day)
        if sample.tzinfo is not None and sample.utcoffset() is not None:
            if moment.tzinfo is None:
                moment = moment.replace(tzinfo=datetime.timezone.utc)
            return moment
        return moment.replace(tzinfo=None)
    if type(sample).__name__ == 'datetime64':
        import numpy as np
        moment = bound.replace(tzinfo=None) if isinstance(bound, datetime.datetime) else bound
        return np.datetime64(moment)
    return bound


class _ChartPick:
    def __init__(self, data):
        self._data = data
        kind = data['kind']
        if kind == 'xy':
            self.x = _new_pick(data['x'])
            self.y = _new_pick(data['y'])
        elif kind == 'point':
            self.row = data['row']
            self.x = data['x']
        elif kind == 'points':
            self.rows = data['rows']

    def _resolve(self, data):
        """@sideEffect Publishes resolved scales without replacing aliased native picks."""
        self._data = data
        if data['kind'] == 'xy':
            self.x._resolve(data['x'])
            self.y._resolve(data['y'])

    @property
    def is_picked(self):
        kind = self._data['kind']
        if kind == 'xy':
            return self.x.is_picked or self.y.is_picked
        if kind == 'point':
            return self._data['isPicked']
        if kind == 'points':
            return bool(self.rows)
        return self._data['part']['kind'] != 'all'


class _AxisPick(_ChartPick):

    @property
    def range(self):
        part = self._data['part']
        axis = self._data.get('axis') or {}
        if axis.get('kind') == 'category':
            return None
        ends = part.get('range') if part['kind'] == 'range' else axis.get('extent')
        if ends is None:
            return None
        if axis.get('kind') == 'time':
            moments = [_python_moment(end) for end in ends]
            if axis.get('isDays'):
                return tuple(moment.date() if moment is not None else None for moment in moments)
            return tuple(moments)
        return tuple(ends)

    @property
    def categories(self):
        part = self._data['part']
        axis = self._data.get('axis') or {}
        if part['kind'] == 'categories':
            return list(part['categories'])
        return list(axis['categories']) if axis.get('kind') == 'category' else None

    def contains(self, value):
        part = self._data['part']
        if part['kind'] == 'categories':
            return _category_in(value, part['categories'])
        if part['kind'] == 'range':
            low, high = self.range
            return _between(value, low, high, part.get('open'))
        return _all(value, True)


class _PointPick(_ChartPick):
    def contains(self, value):
        return _point_in(value, self.x) if self.is_picked else _all(value, False)


class _XYchartPick(_ChartPick):
    def contains(self, x, y):
        first, second = self.x.contains(x), self.y.contains(y)
        if isinstance(first, list) and isinstance(second, list):
            if len(first) != len(second):
                raise ValueError('Both XY columns must have the same length.')
            return [a and b for a, b in zip(first, second)]
        if isinstance(first, list) and isinstance(second, bool):
            return [item and second for item in first]
        if isinstance(first, bool) and isinstance(second, list):
            return [first and item for item in second]
        if isinstance(first, bool) and isinstance(second, bool):
            return first and second
        return first & second


def _new_pick(data):
    kind = data['kind']
    if kind == 'axis':
        return _AxisPick(data)
    if kind == 'point':
        return _PointPick(data)
    if kind == 'xy':
        return _XYchartPick(data)
    return _ChartPick(data)
_reader_limits = {}


class _ReaderFile:
    """A reader's original file, usable by native file APIs through `os.PathLike`."""

    __slots__ = ('path', 'name', 'size', 'type', '_module_path', '_generation', '_reference_key')

    def __init__(self, reference_key):
        state = _reader_files.get()
        if state is None:
            raise RuntimeError('A native file needs its running cell namespace.')
        value = _reader_value[0](state['module_path'], state['generation'], reference_key)
        self.path = str(value.path)
        self.name = str(value.file.name)
        self.size = int(value.file.size)
        self.type = str(value.file.type)
        self._module_path = str(value.modulePath)
        self._generation = int(value.generation)
        self._reference_key = str(value.key)

    def __fspath__(self):
        return self.path

    def __str__(self):
        return self.path

    def __repr__(self):
        return f'File({self.name!r}, {self.size} bytes)'


def _reader_file(reference_key):
    """Reuse a wrapper within the request that qualifies its immutable key.

    @sideEffect Caches the wrapper in the current request.
    """
    state = _reader_files.get()
    if state is None:
        raise RuntimeError('A native file needs its running cell namespace.')
    wrappers = state.get('wrappers')
    if wrappers is None:
        wrappers = state['wrappers'] = {}
    wrapper = wrappers.get(reference_key)
    if wrapper is None:
        wrapper = wrappers[reference_key] = _ReaderFile(reference_key)
    return wrapper


def configure_reader_files(read_value, read_key, limits, make_pick):
    """Keep native values tied to an explicit file key and their current staging namespace."""
    _reader_value[0] = read_value
    _reader_key[0] = read_key
    _make_pick[0] = make_pick
    _reader_limits.update(limits)


def _reader_binding(frame, bindings):
    position = next(itertools.islice(frame.f_code.co_positions(), frame.f_lasti // 2, None), None)
    return bindings.get(position)


def _reader_bindings(source):
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return {}
    bindings = {}
    for node in ast.walk(tree):
        target = None
        if isinstance(node, ast.Assign) and len(node.targets) == 1:
            target = node.targets[0]
        elif isinstance(node, ast.AnnAssign):
            target = node.target
        value = getattr(node, 'value', None)
        if isinstance(target, ast.Name) and isinstance(value, ast.Call):
            bindings[(value.lineno, value.end_lineno, value.col_offset, value.end_col_offset)] = target.id
    return bindings


def _file_input(*, accept=None, multiple=False, label=None):
    state = _reader_files.get()
    if state is None or not state['is_body']:
        raise RuntimeError('Make a file control at the top of its running cell.')
    accept = [] if accept is None else accept
    if not isinstance(accept, (list, tuple)) or not all(
        isinstance(pattern, str) and len(pattern) <= _reader_limits['label'] and
        (pattern.startswith('.') or '/' in pattern) for pattern in accept
    ):
        raise TypeError("file's accept must be extensions or MIME types, such as ['.csv', 'image/*'].")
    if not isinstance(multiple, bool):
        raise TypeError("file's multiple must be True or False.")
    if label is not None and (not isinstance(label, str) or len(label) > _reader_limits['label']):
        raise TypeError("file's label must be short text.")
    records = state['records']
    control_id = state['next_id']
    if control_id >= _reader_limits['controls']:
        raise ValueError(f"A cell makes at most {_reader_limits['controls']} controls.")
    if state['bindings'] is None:
        state['bindings'] = _reader_bindings(state['source'])
    frame = inspect.currentframe()
    try:
        binding = _reader_binding(frame.f_back, state['bindings'])
    finally:
        del frame
    kept = state['kept']
    previous = None
    if label is not None:
        occurrence = sum(record.get('label') == label for record in records)
        matches = [entry for entry in kept if entry.get('label') == label]
        if occurrence < len(matches):
            previous = matches[occurrence]
    else:
        if binding is not None:
            previous = next((entry for entry in kept if entry.get('label') is None and entry.get('exportName') == binding), None)
        if previous is None:
            previous = next((
                entry for entry in kept
                if entry.get('label') is None and entry['id'] == control_id
                and (binding is None or entry.get('exportName') is None or entry.get('exportName') == binding)
            ), None)
    if previous is not None:
        for record in records:
            if record['key'] == previous['value']['key']:
                previous = None
                break
    choice = previous['value'] if previous is not None else None
    file_keys = choice['fileKeys'] if choice is not None else []
    chosen = [_reader_file(key) for key in file_keys]
    if (not multiple and len(chosen) > 1) or any(not _reader_accepts(file, accept) for file in chosen):
        choice, chosen = None, []
    key = choice['key'] if choice is not None else f"{state['scope']}:{control_id}"
    revision = choice['revision'] if choice is not None else 0
    count = 'several' if multiple else 'one'
    record = {
        'kind': 'file', 'id': control_id,
        'accept': list(accept), 'count': count,
        'key': key, 'revision': revision,
        'value': [{'name': file.name, 'size': file.size, 'type': file.type} for file in chosen]
    }
    if label is not None:
        record['label'] = label
    if binding is not None:
        record['exportName'] = binding
    records.append(record)
    state['next_id'] += 1
    state['labels'].append(label)
    if multiple:
        return chosen
    return chosen[0] if chosen else None


def _reader_accepts(file, accept):
    if not accept:
        return True
    name, mime = str(file.name).lower(), str(file.type).lower()
    for pattern in accept:
        pattern = pattern.lower()
        if pattern.startswith('.') and name.endswith(pattern):
            return True
        if pattern.endswith('/*') and mime.startswith(pattern[:-1]):
            return True
        if mime == pattern:
            return True
    return False


def _value_control(kind, options):
    # TypeScript's own control makes it in the Worker, from where the reader left it, so its options,
    # defaults and refusals are the same in every language.
    state = _reader_files.get()
    if state is None or not state['is_body']:
        # TypeScript's words for a control made once its cell has finished.
        raise RuntimeError('A control is made as its cell runs, and this cell has finished. Make it at the top of the cell.')
    if state['bindings'] is None:
        state['bindings'] = _reader_bindings(state['source'])
    frame = inspect.currentframe()
    try:
        binding = _reader_binding(frame.f_back.f_back, state['bindings'])
    finally:
        del frame
    given = {name: _control_option(value) for name, value in options.items() if value is not None}
    # A control is named for what it is assigned to, as a TypeScript control is for its export.
    if 'label' not in given and binding is not None:
        given['label'] = binding
    label = given.get('label')
    control_id = state['next_id']
    if control_id >= _reader_limits['controls']:
        raise ValueError(f"A cell makes at most {_reader_limits['controls']} controls.")
    nth = sum(each == label for each in state['labels'])
    try:
        start = state['controls'].make(kind, control_id, nth, to_js(given, dict_converter=js.Object.fromEntries))
    except JsException as error:
        raise _control_refusal(error) from None
    # Counted as soon as it is made, so a control after a caught conversion error keeps its own id.
    state['next_id'] += 1
    state['labels'].append(label)
    return _native_start(start.to_py())


def _control_option(value):
    # A moment crosses as a JavaScript Date, a clock reading as its text, and a day as its ISO text.
    if isinstance(value, datetime.datetime):
        if value.tzinfo is None:
            return value.strftime('%Y-%m-%dT%H:%M')
        return js.Date.new(value.timestamp() * 1000)
    if isinstance(value, datetime.date):
        return value.isoformat()
    if isinstance(value, (list, tuple)):
        return [_control_option(each) for each in value]
    return value


def _control_refusal(error):
    message = str(error.js_error.message)
    return {'TypeError': TypeError, 'RangeError': ValueError}.get(str(error.js_error.name), RuntimeError)(message)


def _native_start(start):
    kind = start['kind']
    if kind == 'datetime':
        return _aware_moment(start['epochMs'], start['timeZone'], start['wallClock'])
    value = start['value']
    if kind == 'date':
        return datetime.date.fromisoformat(value)
    if kind == 'dateRange':
        return (datetime.date.fromisoformat(value[0]), datetime.date.fromisoformat(value[1]))
    if kind == 'range':
        return (value[0], value[1])
    if kind == 'multiselect':
        return list(value)
    return value


def _aware_moment(epoch_ms, zone_name, wall_clock):
    # The zone from the time zone database, which the cell loads before it runs. A zone the browser
    # knows but the database lacks takes its offset at that moment, and the cell's log says so.
    moment = datetime.datetime.fromtimestamp(epoch_ms / 1000, tz=datetime.timezone.utc)
    import zoneinfo
    try:
        return moment.astimezone(zoneinfo.ZoneInfo(zone_name))
    except zoneinfo.ZoneInfoNotFoundError:
        clock = datetime.datetime.strptime(wall_clock, '%Y-%m-%dT%H:%M')
        offset = clock - moment.replace(tzinfo=None, second=0, microsecond=0)
        # Printed on every run, at the log's warning level, rather than through warnings, which show
        # each message once.
        _printer[0](
            _running_cell.get(), _running_generation.get(), 'warn',
            f"Python's time zone database has no {zone_name}, so this time keeps its offset at that "
            f"moment, {offset}, and doesn't follow the zone's changes.",
        )
        return moment.astimezone(datetime.timezone(offset, zone_name))


def _slider(*, min, max, value, step=None, unit=None, label=None, scale=None, reverse=None):
    return _value_control('slider', {
        'min': min, 'max': max, 'value': value, 'step': step, 'unit': unit, 'label': label,
        'scale': scale, 'reverse': reverse,
    })


def _number(*, value, min=None, max=None, step=None, unit=None, label=None):
    return _value_control('number', {
        'value': value, 'min': min, 'max': max, 'step': step, 'unit': unit, 'label': label,
    })


def _text(*, value, lines=None, placeholder=None, label=None):
    return _value_control('text', {'value': value, 'lines': lines, 'placeholder': placeholder, 'label': label})


def _date(*, value, min=None, max=None, label=None):
    return _value_control('date', {'value': value, 'min': min, 'max': max, 'label': label})


def _datetime(*, value, tz=None, label=None):
    try:
        return _value_control('datetime', {'value': value, 'timeZone': tz, 'label': label})
    except ValueError as error:
        # TypeScript's refusal names its own option, timeZone, which Python spells tz.
        if tz is not None and str(error).startswith("datetime's timeZone, "):
            raise ValueError(f"datetime's tz, {tz!r}, isn't a zone such as 'Europe/London'.") from None
        raise


def _color(*, value, label=None):
    return _value_control('color', {'value': value, 'label': label})


def _choice(*, options, value, label=None):
    return _value_control('choice', {'options': options, 'value': value, 'label': label})


def _multiselect(*, options, value, label=None):
    return _value_control('multiselect', {'options': options, 'value': value, 'label': label})


def _toggle(*, value, label=None):
    return _value_control('toggle', {'value': value, 'label': label})


def _button(*, label):
    return _value_control('button', {'label': label})


def _play(*, duration=None, loop=None, autoplay=None, label=None):
    return _value_control('play', {'duration': duration, 'loop': loop, 'autoplay': autoplay, 'label': label})


# The typerion package holds only its modules, each added by the file that defines it.
_typerion_package = types.ModuleType('typerion')
_typerion_package.__path__ = []
_typerion_package.__all__ = []


def _typerion_missing(name):
    # chart moved to typerion.view. An ImportError here reaches a from-import as it is.
    if name == 'chart':
        raise ImportError('chart is in typerion.view. Write: from typerion.view import chart', name='typerion')
    raise AttributeError(f"module 'typerion' has no attribute {name!r}")


_typerion_package.__getattr__ = _typerion_missing
sys.modules['typerion'] = _typerion_package

_input_module = types.ModuleType('typerion.input')
_INPUT_CONTROLS = {
    'slider': _slider, 'number': _number, 'text': _text, 'date': _date, 'datetime': _datetime,
    'color': _color, 'choice': _choice, 'multiselect': _multiselect, 'toggle': _toggle,
    'button': _button, 'play': _play, 'file': _file_input,
}
_input_module.__all__ = sorted(_INPUT_CONTROLS)
for _control_name, _control_function in _INPUT_CONTROLS.items():
    _control_function.__name__ = _control_name
    setattr(_input_module, _control_name, _control_function)
_typerion_package.input = _input_module
sys.modules['typerion.input'] = _input_module


class _CellError(Exception):
    """A problem with the cell as a whole, which reads best as one sentence with no traceback."""


class _HoldsItself(Exception):
    """A value that holds itself, which no other language's value model can."""


class _CellStream(io.TextIOBase):
    # Each line goes to the log of the cell whose code wrote it, even from a task it left running, so a
    # line never lands in another cell's log. A line written outside any cell is dropped.
    encoding = 'utf-8'

    def __init__(self, level):
        super().__init__()
        self._level = level
        self._partial = {}

    def writable(self):
        return True

    def write(self, text):
        cell = _running_cell.get()
        generation = _running_generation.get()
        if cell is None:
            return len(text)
        state = _reader_files.get()
        if state is not None and text:
            state['has_printed'] = True
        owner = (cell, generation)
        *lines, rest = (self._partial.pop(owner, '') + text).split('\n')
        if rest:
            self._partial[owner] = rest
        for line in lines:
            _printer[0](cell, generation, self._level, line)
        return len(text)

    def flush(self):
        cell = _running_cell.get()
        generation = _running_generation.get()
        rest = self._partial.pop((cell, generation), '') if cell is not None else ''
        if rest:
            _printer[0](cell, generation, self._level, rest)


_stdout = _CellStream('log')
_stderr = _CellStream('error')
sys.stdout = _stdout
sys.stderr = _stderr


# `open` and `io.open` are one function, which every Python reader of a file calls by one name or the
# other, pandas' `read_csv` too. A wrap of it costs only opens, where an audit hook, which Python can
# never remove, runs on every event the interpreter raises, as each `compile` and `exec` does. Both
# names stay one function, so `open is io.open` holds, and the wrap returns and raises what `open` does.
_python_open = io.open


@functools.wraps(_python_open)
def _open(file, *args, **kwargs):
    mode = kwargs.get(_OPEN_MODE, args[0] if args else _READ_MODE)
    _last_open['path'] = file if isinstance(file, str) else None
    _last_open['is_read'] = isinstance(mode, str) and not (_WRITE_MODES & set(mode))
    return _python_open(file, *args, **kwargs)


builtins.open = _open
io.open = _open


def _check_unopened_read(error):
    return (
        isinstance(error, FileNotFoundError) and isinstance(error.filename, str)
        and _last_open['is_read'] and _last_open['path'] == error.filename
    )


def set_printer(printer):
    """Send every line a cell prints to `printer(cell, generation, level, text)`."""
    _printer[0] = printer


def forget_cell(module_path):
    """Release retained exports and schema without cancelling the cell's background tasks."""
    _cell_objects.pop(module_path, None)
    _table_columns_by_cell.pop(module_path, None)


def _cancel_cell_tasks(cell_name, generation):
    """Keep the new request alive while stopping its earlier work.

    @sideEffect Requests cancellation of this cell incarnation's other tasks.
    """
    loop = asyncio.get_event_loop()
    current_request = asyncio.current_task(loop=loop)
    for task in asyncio.all_tasks(loop):
        if task is current_request:
            continue
        context = task.get_context()
        if context.get(_running_cell) == cell_name and context.get(_running_generation) == generation:
            task.cancel()


def drop_cell(cell_name, module_path, generation):
    """Cancel the cell's tasks and forget its retained objects and imported namespace."""
    retire_chart(cell_name, generation)
    _cancel_cell_tasks(cell_name, generation)
    _stdout._partial.pop((cell_name, generation), None)
    _stderr._partial.pop((cell_name, generation), None)
    forget_cell(module_path)
    _imported.pop(module_path, None)
    sys.modules.pop(module_path, None)
    parent, _, name = module_path.rpartition('.')
    package = sys.modules.get(parent)
    if package is not None and hasattr(package, name):
        delattr(package, name)


def _relink_data(folder):
    if os.path.islink(_DATA_LINK):
        if not _OWN_DATA_FOLDER.fullmatch(os.readlink(_DATA_LINK)):
            return
        os.unlink(_DATA_LINK)
    elif os.path.lexists(_DATA_LINK):
        return
    os.symlink(os.path.join(folder, _DATA_FOLDER), _DATA_LINK)


async def run_cell(cell_name, module_path, source, inputs, live_paths, generation, chart_id, file_controls, file_scope, prepare_table, controls, folder):
    """Run one cell, given each cell it imports by the module Python imports it as.

    `live_paths` are the modules of the Python cells whose last run finished, whose objects are kept.
    `folder` is the working directory the cell runs in, which holds its notebook's files.
    Returns the cell's shared values in their JavaScript form and the names that stay Python code, or
    its error, with the path of a file it failed to open as `unopened`.
    """
    _cancel_cell_tasks(cell_name, generation)
    for path in [path for path in _cell_objects if path not in live_paths]:
        del _cell_objects[path]
    for path in [path for path in _table_columns_by_cell if path not in live_paths]:
        del _table_columns_by_cell[path]
    forget_cell(module_path)
    _table_columns_by_cell[module_path] = {}
    schema_token = _schema_owner.set(module_path)
    token = _running_cell.set(cell_name)
    generation_token = _running_generation.set(generation)
    owner, chart_token = begin_chart(cell_name, generation, chart_id)
    owner['prepare_table'] = prepare_table
    file_state = {
        'kept': file_controls, 'scope': file_scope, 'records': [], 'next_id': 0, 'labels': [],
        'controls': controls,
        'source': source, 'bindings': None, 'is_body': True, 'has_printed': False,
        'module_path': module_path, 'generation': generation
    }
    file_token = _reader_files.set(file_state)
    outcome = 'failed'
    try:
        await prepare_matplotlib()
        _patch_http()
        _share_all(inputs)
        namespace = {'__name__': module_path, 'display': display_matplotlib}
        prepare_ipython_display()
        # @python-diagnostics: imports done
        _relink_data(folder)
        os.chdir(folder)
        # Capture the result once without printing it, including calls such as `df.head()`.
        # @python-diagnostics: author code started
        value = await eval_code_async(
            source, globals=namespace, filename=_CELL_FILE_PREFIX + cell_name,
            return_mode='last_expr', quiet_trailing_semicolon=False
        )
        # @python-diagnostics: author code finished
        has_figure_value = finish_matplotlib(owner, value)
        # @python-diagnostics: figure collection finished
        if owner['pending_pick'] is not None:
            prepared = await controls.prepareChart()
            owner['pending_pick']._resolve(prepared.to_py())
        result = _shared_of(namespace, module_path)
        result['fileControls'] = file_state['records']
        if (
            not has_figure_value and value is not None and owner['face_kind'] is None
            and not result['exports'] and not result['code']
            and not file_state['has_printed'] and file_state['next_id'] == 0
        ):
            unshown = _unshown_value(source, value)
            if unshown is not None:
                _printer[0](cell_name, generation, 'warn', unshown)
        if owner['display'] is not None:
            result['display'] = owner['display']
        outcome = 'finished'
        return result
    except _CellError as error:
        return {'error': str(error), 'fileControls': file_state['records']}
    except BaseException as error:
        if isinstance(error, SyntaxError) and error.text is not None and error.text.lstrip().startswith(('%', '!')):
            return {
                'error': 'Notebook magics are not Python: remove this line and import packages by name instead of installing them.',
                'fileControls': file_state['records']
            }
        # A reader that opens through `open()`, as pandas does, keeps the path the cell gave it. Ask
        # before the traceback is formatted, which opens files of its own.
        is_unopened_read = _check_unopened_read(error)
        name = error.name if isinstance(error, ModuleNotFoundError) else None
        result = {'error': _format(error), 'fileControls': file_state['records']}
        if is_unopened_read:
            result['unopened'] = error.filename
        if isinstance(name, str) and name and name.split('.', 1)[0] not in (
            '__main__', 'cell', 'typerion', 'js', 'pyodide_js', 'pyodide', '_pyodide'
        ):
            result['package'] = {'ecosystem': 'python', 'name': name}
        return result
    finally:
        file_state['is_body'] = False
        file_state['kept'] = []
        file_state['source'] = ''
        file_state['bindings'] = None
        file_state['records'] = []
        file_state['controls'] = None
        _reader_files.reset(file_token)
        sys.stdout.flush()
        sys.stderr.flush()
        finish_chart(owner, chart_token, outcome)
        owner['prepare_table'] = None
        _running_cell.reset(token)
        _running_generation.reset(generation_token)
        if module_path not in _cell_objects:
            _table_columns_by_cell.pop(module_path, None)
        _schema_owner.reset(schema_token)


def _unshown_value(source, value):
    tree = ast.parse(source)
    last = tree.body[-1] if tree.body else None
    if not isinstance(last, ast.Expr):
        return None
    expression = ast.get_source_segment(source, last.value)
    if expression is None or len(expression) > _MAX_SHOWN or '\n' in expression:
        expression = '...'
    if _library(value) in ('pandas', 'polars') and type(value).__name__ == 'DataFrame':
        return f"This data frame was not shown: import table with `from typerion.view import table` and call `table({expression})`."
    return f"This value was not shown: use `print({expression})` to print it, or assign it to a name and add that name to `__all__` to share it."


def _patch_http():
    # Once a cell that may read the web loads pyodide_http, urllib goes through the browser for the
    # interpreter's life, and requests does too from when it's installed, even for a cell that reads
    # an address it was handed. Each is patched once, so an author's own stub of either survives.
    try:
        import pyodide_http
    except ModuleNotFoundError:
        return
    if 'urllib' not in _http_patched:
        import urllib.error

        pyodide_http.patch_urllib()
        _word_unanswered_send('pyodide_http._urllib', urllib.error.URLError)
        _http_patched.add('urllib')
    if 'requests' not in _http_patched and importlib.util.find_spec('requests') is not None:
        import requests

        pyodide_http.patch_requests()
        _word_unanswered_send('pyodide_http._requests', requests.ConnectionError)
        _http_patched.add('requests')


def _word_unanswered_send(module_name, error_type):
    # pyodide_http's routes each send through the `send` they import. A read no response came back
    # from raises the error type the route's own code raises, worded as every language words it. If a
    # later pyodide_http moves `send`, its own behavior stays, so a URL can still be read. These
    # synchronous reads get no bound: each browser fails one with no response at once, and an XHR
    # timeout would cover the whole body, cutting off a large file on a slow line.
    try:
        module = importlib.import_module(module_name)
    except ImportError:
        return
    send = getattr(module, 'send', None)
    if send is None:
        return

    def send_or_word(request, *args, **options):
        try:
            response = send(request, *args, **options)
        except JsException as error:
            if error.name != 'NetworkError':
                raise
            raise error_type(_describe_unread_url(getattr(request, 'url', request))) from None
        if response.status_code == 0:
            raise error_type(_describe_unread_url(getattr(request, 'url', request)))
        return response

    module.send = send_or_word


def configure_url_reads(describe_unread, answer_bound_ms, network_failure_messages):
    """Word a URL read no response came back from, and route `pyfetch` through that wording."""
    _describe_unread[0] = describe_unread
    _network_failure_messages[0] = frozenset(network_failure_messages)
    _url_answer_bound_s[0] = answer_bound_ms / 1000
    _word_unanswered_pyfetch()


def _word_unanswered_pyfetch():
    # pyfetch raises its own AbortError for any failed fetch, with the browser's message. A fetch with
    # no response fails as a JavaScript TypeError, unlike an abort, so only that one is worded. In
    # WebKit a failed fetch's rejection never reaches an awaiting Python, so the fetch settles in
    # JavaScript and hands Python its outcome. One whose response doesn't start within the bound is
    # worded the same. The bound ends when headers arrive, so a slow body is never cut off. Any cell
    # can call pyfetch, so this holds from the interpreter's start.
    import pyodide.http
    from pyodide.http import _pyfetch

    fetch = getattr(_pyfetch, '_jsfetch', None)
    original = pyodide.http.pyfetch
    if fetch is None or 'fetcher' not in inspect.signature(original).parameters:
        return

    settled_fetch = run_js(_SETTLED_FETCH)(fetch)

    async def fetch_or_word(request, options):
        unread = JsException('TypeError', _describe_unread_url(getattr(request, 'url', request)))
        reading = settled_fetch(request, options)
        answer = asyncio.ensure_future(reading.settled)
        try:
            done, _ = await asyncio.wait({answer}, timeout=_url_answer_bound_s[0])
        except asyncio.CancelledError:
            reading.abort()
            raise
        finally:
            # A fetch still running when its cell moves on, past the bound or stopped, settles with
            # nobody left to tell.
            if not answer.done():
                answer.add_done_callback(_settle_quietly)
        if not done:
            reading.abort()
            raise unread
        outcome = answer.result()
        if outcome.failure is None:
            return outcome.response
        if outcome.failure == 'TypeError' and outcome.message in _network_failure_messages[0]:
            raise unread
        raise JsException(outcome.failure, outcome.message)

    async def pyfetch(request, /, *, fetcher=None, **options):
        return await original(request, fetcher=fetcher or fetch_or_word, **options)

    pyfetch.__doc__ = original.__doc__
    pyodide.http.pyfetch = pyfetch


def _settle_quietly(answer):
    if not answer.cancelled():
        answer.exception()


def _describe_unread_url(url):
    return _describe_unread[0](str(url))


def _share_all(inputs):
    # Only the cells this run gives are importable, so a cell dropped since an earlier run is gone.
    for path in [path for path in sys.modules if path == _CELL_PACKAGE or path.startswith(_CELL_PACKAGE + '.')]:
        del sys.modules[path]
    # Deepest first, and off its parent too, so a notebook dropped since leaves nothing to reach.
    for path in sorted(_notebook_modules, key=len, reverse=True):
        module = sys.modules.pop(path, None)
        parent, _, name = path.rpartition('.')
        holder = sys.modules.get(parent)
        if holder is not None and module is not None and getattr(holder, name, None) is module:
            delattr(holder, name)
    _notebook_modules.clear()
    _imported.clear()
    _package(_CELL_PACKAGE)
    made = {}
    native = {}
    budget = [0, 0, 0]
    try:
        for path, shared in inputs.items():
            _share(path, shared, made, native, budget)
    except RecursionError:
        raise _CellError('This cell imports Python data nested too deeply to copy safely. Share a shallower result.') from None


def _share(path, shared, made, native, budget):
    language = shared['language']
    # A cell read at another path, as an imported notebook is, keeps its objects under the module it ran as.
    source = shared.get('modulePath', path)
    picks = {id(entry['target']): entry['data'] for entry in shared.get('pickReferences', [])}
    values = _cell_objects.get(source) if language == 'python' else _from_js(shared['values'], made, shared.get('columnTypes'), picks)
    if values is None:
        raise _CellError(path + ' ran in a Python that has since stopped, so it runs again before this cell.')
    if language == 'python':
        owner = _schema_owner.get()
        if owner is not None:
            _table_columns_by_cell[owner].update(_table_columns_by_cell.get(source, {}))
        values = _copy_import(values, native, budget)
    module = types.ModuleType(path)
    module.__dict__.update(values)
    module.__all__ = list(values)
    sys.modules[path] = module
    _imported[path] = {'language': language, 'left_behind': dict(shared['leftBehind'])}
    parent, _, name = path.rpartition('.')
    setattr(_package(parent), name, module)
    if not path.startswith(_CELL_PACKAGE + '.'):
        _notebook_modules.add(path)


def _count_import(budget, containers=0, items=0, size=0):
    budget[0] += containers
    budget[1] += items
    budget[2] += size
    if (budget[0] > _IMPORT_MAX_CONTAINERS or budget[1] > _IMPORT_MAX_ITEMS
            or budget[2] > _IMPORT_MAX_BYTES):
        raise _CellError(_IMPORT_LIMIT_MESSAGE)


def _copy_import(value, memo, budget):
    """Copy supported data with one identity memo across a reader's imports."""
    kind = type(value)
    if kind in (type(None), bool, int, float, complex, str, bytes, range):
        return value
    identity = id(value)
    if identity in memo:
        return memo[identity]
    if kind not in (dict, list, set, frozenset, tuple, bytearray):
        library = kind.__module__.split('.')[0]
        if library == 'numpy':
            import numpy as np
            if kind is np.ndarray:
                return _copy_import_array(value, memo, budget)
        if library == 'pandas':
            import pandas as pd
            if kind in (pd.DataFrame, pd.Series):
                return _copy_import_frame(value, memo, budget)
            if isinstance(value, pd.Index):
                _count_import(budget, containers=1, size=value.nbytes)
                result = memo[identity] = value.copy(deep=True)
                if type(value) is pd.Index and value.dtype == object:
                    source = value.to_numpy(copy=False)
                    target = result.to_numpy(copy=False)
                    target.flags.writeable = True
                    _copy_import_array_objects(source, target, memo, budget)
                if type(value) is pd.MultiIndex:
                    result = result.set_levels([_copy_import(level, memo, budget) for level in value.levels])
                    memo[identity] = result
                return result
        # Constructors, descriptors, and custom attribute access are capabilities, not plain fields.
        if (dataclasses.is_dataclass(value) and not isinstance(value, type)
                and kind.__getattribute__ is object.__getattribute__
                and all(not hasattr(getattr(kind, field.name, None), '__set__')
                        or isinstance(getattr(kind, field.name, None), types.MemberDescriptorType)
                        for field in dataclasses.fields(value))):
            _count_import(budget, containers=1)
            result = memo[identity] = object.__new__(kind)
            attributes = dict(vars(value)) if hasattr(value, '__dict__') else {}
            for field in dataclasses.fields(value):
                if hasattr(value, field.name):
                    attributes[field.name] = getattr(value, field.name)
            _count_import(budget, items=len(attributes))
            for name, item in attributes.items():
                object.__setattr__(result, name, _copy_import(item, memo, budget))
            return result
        return value
    items_count = 0 if kind is bytearray else len(value) * (2 if kind is dict else 1)
    _count_import(budget, containers=1, items=items_count)
    if kind is bytearray:
        _count_import(budget, size=len(value))
        result = memo[identity] = bytearray(value)
        return result
    if kind is dict:
        result = memo[identity] = {}
        for key, item in value.items():
            result[_copy_import(key, memo, budget)] = _copy_import(item, memo, budget)
        return result
    if kind is list:
        result = memo[identity] = []
        columns = _find_table_columns(value)
        if columns is not None:
            _remember_table_columns(result, columns)
        result.extend(_copy_import(item, memo, budget) for item in value)
        return result
    if kind is set:
        result = memo[identity] = set()
        result.update(_copy_import(item, memo, budget) for item in value)
        return result
    # A tuple can cycle through a list. The recursive visit may finish its private tuple first.
    items = [_copy_import(item, memo, budget) for item in value]
    if identity in memo:
        return memo[identity]
    result = tuple(items) if kind is tuple else frozenset(items)
    memo[identity] = result
    return result


def _copy_import_array(value, memo, budget):
    _count_import(budget, containers=1, size=value.nbytes)
    result = memo[id(value)] = value.copy()
    _copy_import_array_objects(value, result, memo, budget)
    return result


def _copy_import_array_objects(source, target, memo, budget):
    if not source.dtype.hasobject:
        return
    if source.dtype.names is not None:
        for name in source.dtype.names:
            _copy_import_array_objects(source[name], target[name], memo, budget)
        return
    _count_import(budget, items=source.size)
    for index, item in enumerate(source.flat):
        target.flat[index] = _copy_import(item, memo, budget)


def _copy_import_frame(value, memo, budget):
    import pandas as pd
    import numpy as np
    is_frame = type(value) is pd.DataFrame
    # Constructors omit `attrs`, avoiding pandas' recursive deepcopy hooks before our memo exists.
    plain = type(value)(value, copy=False)
    size = int(plain.memory_usage(index=False, deep=False).sum()) if is_frame else plain.nbytes
    _count_import(budget, containers=1, size=size)
    result = memo[id(value)] = type(value)(plain, copy=True)
    result.flags.allows_duplicate_labels = value.flags.allows_duplicate_labels
    result.index = _copy_import(value.index, memo, budget)
    if is_frame:
        result.columns = _copy_import(value.columns, memo, budget)
    # The public `attrs` setter copies its dict, breaking aliases and cycles in the private graph.
    result._attrs = _copy_import(value.attrs, memo, budget)
    # pandas deep copies numeric buffers, but deliberately leaves object-column contents shared.
    columns = enumerate(plain.items()) if is_frame else [(0, (None, plain))]
    for position, (_, column) in columns:
        if column.dtype != np.dtype('O'):
            continue
        original = column.to_numpy(copy=False)
        _count_import(budget, size=original.nbytes)
        copied = original.copy()
        _copy_import_array_objects(original, copied, memo, budget)
        if is_frame:
            result.isetitem(position, copied)
        else:
            result.iloc[:] = copied
    return result


def _package(path):
    if path in sys.modules:
        return sys.modules[path]
    package = types.ModuleType(path)
    package.__path__ = []
    sys.modules[path] = package
    if path != _CELL_PACKAGE and not path.startswith(_CELL_PACKAGE + '.'):
        _notebook_modules.add(path)
    parent, _, name = path.rpartition('.')
    if parent:
        setattr(_package(parent), name, package)
    return package


def _shared_of(namespace, module_path):
    names = namespace.get('__all__', [])
    if not isinstance(names, (list, tuple)) or not all(isinstance(name, str) and name.isidentifier() for name in names):
        shown = repr(names)[:_MAX_SHOWN]
        raise _CellError("__all__ must be a list of names, such as ['total'], and it is " + shown + '.')
    missing = [name for name in names if name not in namespace]
    if missing:
        raise _CellError('__all__ lists ' + ', '.join(missing) + ", which this cell doesn't define.")
    shared = {name: namespace[name] for name in names}
    exports = {}
    code = {}
    deferred = {}
    picks = {}
    for name, value in shared.items():
        previous_picks = set(picks)
        head = _preview_head(value)
        plain = _plain_or_none(value, picks) if head is None else _plain_or_none(head[0], picks, value)
        if plain is not None and _has_js_form(plain[0]):
            exports[name] = plain[0]
            if head is not None:
                deferred[name] = head[1]
        else:
            for key in picks.keys() - previous_picks:
                del picks[key]
            code[name] = type(value).__name__
    _cell_objects[module_path] = shared
    _retain_table_columns(module_path, shared)
    return {'exports': exports, 'code': code, 'deferred': deferred}


def share_values(module_path, names):
    """The JavaScript form of each of `names` the cell at `module_path` shares, built whole.

    Python importers never wait on this: they copy the live object. A value that turns out to have no
    JavaScript form past its first items, such as a list that holds itself, stays Python code.
    """
    shared = _cell_objects.get(module_path)
    if shared is None:
        return {'error': module_path + ' ran in a Python that has since stopped, so it runs again before this cell.'}
    exports = {}
    code = {}
    picks = {}
    token = _schema_owner.set(module_path if module_path in _table_columns_by_cell else None)
    try:
        for name in names:
            value = shared[name]
            previous_picks = set(picks)
            plain = _plain_or_none(value, picks)
            if plain is not None and _has_js_form(plain[0]):
                exports[name] = plain[0]
            else:
                for key in picks.keys() - previous_picks:
                    del picks[key]
                code[name] = type(value).__name__
    finally:
        _schema_owner.reset(token)
    return {'exports': exports, 'code': code}


def _preview_head(value):
    """The first `_PREVIEW_ITEMS` of a longer list, tuple, array, frame or series, with its length."""
    library = _library(value)
    if library in ('pandas', 'polars') and type(value).__name__ in ('DataFrame', 'Series'):
        head = value.iloc[:_PREVIEW_ITEMS] if library == 'pandas' else value.head(_PREVIEW_ITEMS)
    elif library == 'numpy' and type(value).__name__ == 'ndarray' and value.ndim > 0:
        head = value[:_PREVIEW_ITEMS]
    elif type(value) in (list, tuple):
        head = value[:_PREVIEW_ITEMS]
    else:
        return None
    count = len(value)
    return (head, count) if count > _PREVIEW_ITEMS else None


def _plain_or_none(value, picks, whole=None):
    # A value that holds itself stays in Python, as code does, since only Python can hold it. A head
    # keeps the column schema its `whole` list carries.
    try:
        rows, columns = _table_rows(value)
        if columns is None and whole is not None:
            columns = _find_table_columns(whole)
        return (_for_js(rows, set(), columns, picks),)
    except _HoldsItself:
        return None


def _from_js(value, made, column_types=None, picks=None):
    # Calendar identity survives the Date transport, independently of a timestamp's hour.
    # `made` preserves aliases while each container becomes native Python data.
    if value is None or value is jsnull:
        return None
    if type(value).__name__ == 'JsBigInt':
        return int(value)
    if isinstance(value, memoryview) and value.format == 'B':
        return bytes(value)
    constructor = getattr(getattr(value, 'constructor', None), 'name', None) if isinstance(value, JsProxy) else None
    if constructor == 'Date':
        moment = _python_moment(value.getTime())
        if moment is not None and getattr(value, '__typerionCalendarDate', False):
            return moment.date()
        return moment
    if constructor == 'Uint8Array':
        return bytes(value.to_py())
    if constructor == 'File':
        return _reader_file(_reader_key[0](value))
    if isinstance(value, (dict, list)) and id(value) in made:
        return made[id(value)]
    if isinstance(value, dict) and picks is not None and id(value) in picks:
        payload_columns = column_types.get('data') if column_types else None
        kind = picks[id(value)]['kind']
        cls = {'axis': _AxisPick, 'point': _PointPick, 'xy': _XYchartPick}.get(kind, _ChartPick)
        result = made[id(value)] = cls.__new__(cls)
        data = _from_js(picks[id(value)], made, payload_columns, picks)
        result.__init__(data)
        return result
    if isinstance(value, dict) and set(value) == {'__typerionTime'}:
        return datetime.time.fromisoformat(value['__typerionTime'])
    if isinstance(value, dict):
        result = made[id(value)] = {}
        result.update((key, _from_js(item, made, column_types.get(key) if column_types else None, picks)) for key, item in value.items())
        return result
    if isinstance(value, list):
        result = made[id(value)] = []
        columns = column_types.get('columnTypes') if column_types else None
        if columns is not None:
            _remember_table_columns(result, columns)
        children = column_types.get('values', {}) if column_types else {}
        result.extend(
            _from_js(item, made, children.get(str(index)), picks)
            for index, item in enumerate(value)
        )
        return result
    if isinstance(value, set):
        return {_from_js(item, made, None, picks) for item in value}
    return value


def _python_moment(milliseconds):
    # An invalid Date, or one past the years Python holds, has no datetime, so it crosses as None.
    try:
        return datetime.datetime(1970, 1, 1, tzinfo=datetime.timezone.utc) + datetime.timedelta(milliseconds=milliseconds)
    except (ValueError, OverflowError, OSError, TypeError):
        return None


def _table_rows(value):
    """A value's rows and column schema, as every table display and every other language reads them."""
    pandas = sys.modules.get('pandas')
    if pandas is not None and isinstance(value, pandas.DataFrame):
        value = _labelled_frame(value)
    rows = _plain(value)
    return rows, _frame_columns(value, rows)


def _labelled_frame(frame):
    # A frame's row labels lead as columns named as `reset_index` names them, so a reader sees which
    # row is which. Only an unnamed default range carries no meaning. A MultiIndex column's levels
    # join with `_`, skipping empty levels, so `('x', 'mean')` reads `x_mean`.
    import pandas as pd
    if isinstance(frame.columns, pd.MultiIndex):
        frame = frame.set_axis([_joined_column_name(name) for name in frame.columns], axis='columns')
    index = frame.index
    if (isinstance(index, pd.RangeIndex) and index.name is None
            and index.start == 0 and index.step == 1 and index.stop == len(frame)):
        return frame
    fallback = 'index' if 'index' not in frame.columns else 'level_0'
    names = list(index.names)
    for level, name in enumerate(names):
        if name is None:
            names[level] = f'level_{level}' if isinstance(index, pd.MultiIndex) else fallback
    _check_frame_column_names([*names, *frame.columns])
    return frame.reset_index(names=names)


def _joined_column_name(levels):
    return '_'.join(str(level) for level in levels if level is not None and str(level) != '')


def _check_frame_column_names(names):
    seen = set()
    for name in names:
        name = str(js.String(to_js(name, create_pyproxies=False)))
        if name in seen:
            raise ValueError(f"This table has two columns named `{name}`. Give each column a different name before sharing it between languages.")
        seen.add(name)


def _plain(value):
    if hasattr(value, 'to_dicts'):
        return value.to_dicts()
    if hasattr(value, 'to_dict') and hasattr(value, 'columns'):
        _check_frame_column_names(value.columns)
        rows = value.to_dict(orient='records')
        for name, column in value.items():
            for row, missing in zip(rows, column.isna()):
                if missing:
                    row[name] = None
        return rows
    if hasattr(value, 'to_list'):
        return value.to_list()
    if hasattr(value, 'dtype') and hasattr(value, 'tolist'):
        return value.tolist()
    return value


def _frame_columns(value, rows):
    if hasattr(value, 'to_dicts') and hasattr(value, 'schema'):
        kinds = ((name, _polars_kind(dtype)) for name, dtype in value.schema.items())
    elif hasattr(value, 'to_dict') and hasattr(value, 'dtypes') and hasattr(value, 'columns'):
        kinds = ((name, _pandas_kind(dtype)) for name, dtype in value.dtypes.items())
    else:
        return None
    return [
        {'name': str(js.String(to_js(name, create_pyproxies=False))), 'type': kind if kind is not None else _column_kind(rows, name),
         'hasBlank': any(row.get(name) is None for row in rows)}
        for name, kind in kinds
    ]


def _polars_kind(dtype):
    name = dtype.base_type().__name__
    if dtype.is_numeric():
        return 'number'
    if name == 'Boolean':
        return 'boolean'
    if name in ('String', 'Categorical', 'Enum'):
        return 'text'
    if name == 'Date':
        return 'date'
    if name == 'Datetime':
        return 'datetime'
    return 'other'


def _pandas_kind(dtype):
    kind = getattr(dtype, 'kind', None)
    if kind in ('i', 'u', 'f'):
        return 'number'
    if kind == 'b':
        return 'boolean'
    if kind == 'M':
        return 'datetime'
    name = str(dtype)
    if kind in ('U', 'S') or name == 'category' or name.startswith(('string', 'str')):
        return 'text'
    return None


def _column_kind(rows, name):
    kinds = set()
    for row in rows:
        value = row.get(name)
        if value is None:
            continue
        if isinstance(value, bool):
            kinds.add('boolean')
        elif isinstance(value, (int, float)):
            kinds.add('number')
        elif isinstance(value, str):
            kinds.add('text')
        elif isinstance(value, datetime.datetime):
            kinds.add('datetime')
        elif isinstance(value, datetime.date):
            kinds.add('date')
        elif isinstance(value, datetime.time):
            kinds.add('time')
        else:
            kinds.add('other')
    return next(iter(kinds)) if len(kinds) == 1 else 'text' if kinds else 'other'


def _for_js(value, holding, column_types=None, picks=None):
    # Missing data is explicitly null. Naive datetimes use UTC, while dates retain their calendar kind.
    # `holding` tracks containers being read, to refuse cycles.
    if isinstance(value, _ChartPick):
        if picks is not None and id(value) in picks:
            return picks[id(value)]
        placeholder = _make_pick[0](js.JSON.parse('{"kind":"points","rows":[]}'))
        if picks is not None:
            picks[id(value)] = placeholder
        payload = to_js(_for_js(value._data, holding, None, picks), create_pyproxies=False, dict_converter=js.Object.fromEntries)
        result = _make_pick[0](payload)
        js.Reflect.deleteProperty(placeholder.data, 'rows')
        js.Object.assign(placeholder.data, result.data)
        return placeholder
    if value is None:
        return jsnull
    if isinstance(value, _ReaderFile):
        return _reader_value[0](value._module_path, value._generation, value._reference_key).file
    if isinstance(value, datetime.datetime):
        return _js_date(value)
    if isinstance(value, datetime.date):
        moment = _js_date(datetime.datetime(value.year, value.month, value.day, tzinfo=datetime.timezone.utc))
        descriptor = to_js({'value': True}, create_pyproxies=False, dict_converter=js.Object.fromEntries)
        return js.Object.defineProperty(moment, '__typerionCalendarDate', descriptor)
    if isinstance(value, datetime.time):
        return {'__typerionTime': value.isoformat()}
    if not isinstance(value, (dict, list, tuple)):
        return value
    if id(value) in holding:
        raise _HoldsItself()
    holding.add(id(value))
    try:
        if isinstance(value, dict):
            return {key: _for_js(item, holding, None, picks) for key, item in value.items()}
        if column_types is None:
            column_types = _find_table_columns(value)
        if column_types is not None:
            rows = to_js([_for_js(item, holding, None, picks) for item in value], create_pyproxies=False, dict_converter=js.Object.fromEntries)
            rows.columnTypes = to_js(column_types, create_pyproxies=False, dict_converter=js.Object.fromEntries)
            return rows
        return [_for_js(item, holding, None, picks) for item in value]
    finally:
        holding.discard(id(value))


def _js_date(moment):
    # NaT has no Date, so it crosses as null.
    if _library(moment) == 'pandas':
        import pandas as pd
        if pd.isna(moment):
            return jsnull
    try:
        micros = _datetime_microseconds(moment)
        milliseconds = micros // 1000 if micros >= 0 else -((-micros) // 1000)
        return js.Date.new(milliseconds)
    except (OverflowError, TypeError, ValueError):
        raise _HoldsItself() from None


def _has_js_form(value):
    # Code, such as a function, a class or an open file, has none, so only Python cells receive it.
    if isinstance(value, _ChartPick):
        return True
    try:
        to_js(value, create_pyproxies=False, dict_converter=js.Object.fromEntries)
    except Exception:
        return False
    return True


def _format(error):
    _explain(error)
    # A StopIteration out of a cell's code reaches the coroutine the cell runs in, which raises it
    # again as a RuntimeError of its own, so the cell's own error is the one shown.
    if isinstance(error, RuntimeError) and isinstance(error.__cause__, StopIteration):
        error = error.__cause__
    report = traceback.TracebackException.from_exception(error)
    _keep_cell_frames(report, set())
    return ''.join(report.format()).strip()


def _explain(error):
    if isinstance(error, ValueError) and re.search(r'read.?only', str(error), re.IGNORECASE):
        error.add_note(_OWNERSHIP_MESSAGE)
    # A name another cell didn't share, or shared with no Python form, gets a note on how to read it.
    if not isinstance(error, ImportError) or error.name is None:
        return
    name = error.name
    imported = _imported.get(name)
    module = sys.modules.get(name)
    if imported is None or module is None:
        return
    asked = getattr(error, 'name_from', None)
    kind = imported['left_behind'].get(asked)
    if kind is not None:
        error.add_note(name + "'s " + asked + ' is ' + kind + '.')
        return
    shared = ', '.join(getattr(module, '__all__', [])) or 'nothing'
    error.add_note(name + ' shares ' + shared + '. ' + _SHARE_HINTS[imported['language']])


def _keep_cell_frames(report, seen):
    # Each error in the chain keeps only cells' lines, whichever cell they're in, named by the cell
    # alone, as its author knows it.
    if report is None or id(report) in seen:
        return
    seen.add(id(report))
    frames = [frame for frame in report.stack if frame.filename.startswith(_CELL_FILE_PREFIX)]
    for frame in frames:
        # Reading the line first caches it, since the source lookup goes by the original file name.
        frame.line
        frame.filename = _name_cell_file(frame.filename)
    report.stack = traceback.StackSummary.from_list(frames)
    if getattr(report, 'filename', None) is not None:
        report.filename = _name_cell_file(report.filename)
    _keep_cell_frames(report.__cause__, seen)
    _keep_cell_frames(report.__context__, seen)


def _name_cell_file(filename):
    return filename.removeprefix(_CELL_FILE_PREFIX)


def _remember_table_columns(value, columns):
    owner = _schema_owner.get()
    if owner is not None:
        _table_columns_by_cell[owner][id(value)] = (value, columns)


def _find_table_columns(value):
    if not isinstance(value, list):
        return None
    for tables in _table_columns_by_cell.values():
        entry = tables.get(id(value))
        if entry is not None and entry[0] is value:
            _remember_table_columns(value, entry[1])
            return entry[1]
    return None


def _retain_table_columns(module_path, shared):
    # GC references include native containers without invoking authored iterators. Interpreter frames
    # and the runner's own registries are not ownership roots for a cell's schema.
    tables = _table_columns_by_cell[module_path]
    if not tables:
        return
    retained = {}
    seen = {id(globals()), id(_cell_objects), id(_table_columns_by_cell), id(_imported),
            id(sys.modules), id(tables), id(retained)}

    def visit(value):
        if len(retained) == len(tables):
            return
        identity = id(value)
        if identity in seen:
            return
        seen.add(identity)
        entry = tables.get(identity)
        if entry is not None and entry[0] is value:
            retained[identity] = entry
        if isinstance(value, (types.FrameType, types.TracebackType, types.CodeType)):
            return
        if isinstance(value, types.ModuleType):
            if value.__name__.startswith(_CELL_PACKAGE + '.'):
                visit(vars(value))
            return
        if isinstance(value, type) and not value.__module__.startswith(_CELL_PACKAGE + '.'):
            return
        if isinstance(value, types.FunctionType):
            if (value.__module__ or '').startswith(_CELL_PACKAGE + '.'):
                visit(value.__globals__)
            visit(value.__dict__)
            visit(value.__defaults__)
            visit(value.__kwdefaults__)
            for cell in value.__closure__ or ():
                try:
                    visit(cell.cell_contents)
                except ValueError:
                    pass
            return
        for item in gc.get_referents(value):
            visit(item)

    visit(shared)
    _table_columns_by_cell[module_path] = retained
