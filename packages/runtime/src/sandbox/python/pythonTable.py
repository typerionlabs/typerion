"""Tables use the shared JavaScript codec and return subsets of their native input."""

from pyodide.ffi import JsException


def table(data, *, select=None, key=None):
    """Show rows from a list of dicts or a pandas or Polars DataFrame.

    With select='many', return selected original dicts or a same-kind frame, initially empty.
    With select='one', return one original dict or a one-row frame, or None.
    A key names a unique column value that keeps a row selected across changes.
    Without select or key, show the table and return None.
    """
    owner = _chart_owner.get()
    if owner is None or not owner['is_active']:
        raise RuntimeError('table must be called while its cell body is running.')
    pandas = sys.modules.get('pandas')
    polars = sys.modules.get('polars')
    is_pandas = pandas is not None and isinstance(data, pandas.DataFrame)
    is_polars = polars is not None and isinstance(data, polars.DataFrame)
    if not (is_pandas or is_polars or isinstance(data, list) and all(isinstance(row, dict) for row in data)):
        raise TypeError('table takes a data frame, or a list of dicts of column names to values.')
    rows = _plain(data)
    converted = to_js(
        _for_js(rows, set(), _frame_columns(data, rows)),
        create_pyproxies=False, dict_converter=js.Object.fromEntries)
    prepared = owner['prepare_table'](converted)
    if owner['face_kind'] is not None:
        what = 'the second table' if owner['face_kind'] == 'table' else 'the table'
        raise RuntimeError('This cell already shows a ' + owner['face_kind'] + '. Put ' + what + ' in its own cell.')
    owner['face_kind'] = 'table'
    prepared()
    if select is None and key is None:
        return None
    if select not in ('one', 'many'):
        given = "'" + select + "'" if isinstance(select, str) else repr(select)
        raise ValueError("select takes 'one' or 'many', not " + given + '.')
    if key is not None and not isinstance(key, str):
        raise TypeError('key names a column, as a string, not ' + repr(key) + '.')
    try:
        positions = (prepared(select) if key is None else prepared(select, key)).to_py()
    except JsException as error:
        raise ValueError(str(error.js_error.message)) from None
    if isinstance(data, list):
        picked = [data[position] for position in positions]
        columns = _find_table_columns(data)
        if select == 'many' and columns is not None:
            _remember_table_columns(picked, columns)
        return (picked[0] if picked else None) if select == 'one' else picked
    picked = (data[positions] if positions else data.head(0)) if is_polars else data.iloc[positions]
    return (picked if len(picked) > 0 else None) if select == 'one' else picked


_view_module = types.ModuleType('typerion.view')
_view_module.__all__ = ['table', 'chart']
_view_module.table = table
_view_module.chart = chart
sys.modules['typerion'].view = _view_module
sys.modules['typerion.view'] = _view_module
