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
        raise RuntimeError(_already_shows(owner['face_kind'], 'table'))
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


# An SVG document may open with an XML prolog and comments, as TypeScript's svg allows.
_SVG_START = re.compile(r'\s*(<\?xml[^>]*>\s*)?(<!--.*?-->\s*)*<svg\b', re.DOTALL)


def svg(markup):
    """Show an SVG document as this cell's face. data-ink on an element colors it from the theme."""
    owner = _chart_owner.get()
    if owner is None or not owner['is_active']:
        raise RuntimeError('svg must be called while its cell body is running.')
    if owner['face_kind'] is not None:
        raise RuntimeError(_already_shows(owner['face_kind'], 'svg'))
    if not isinstance(markup, str) or _SVG_START.match(markup) is None:
        raise TypeError('svg takes the markup of an SVG document, starting with <svg>.')
    owner['display'] = {'kind': 'svg', 'markup': markup}
    owner['face_kind'] = 'svg'


_view_module = types.ModuleType('typerion.view')
_view_module.__all__ = ['table', 'chart', 'svg']
_view_module.table = table
_view_module.chart = chart
_view_module.svg = svg
sys.modules['typerion'].view = _view_module
sys.modules['typerion.view'] = _view_module
