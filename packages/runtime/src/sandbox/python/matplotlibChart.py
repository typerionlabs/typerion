"""Chart figures owned by the cell incarnation and body that drew them."""

import contextvars
import datetime as _chart_datetime
import html
import importlib.util
import io
import json as _chart_json
import math
import re
import sys
import types
from html.parser import HTMLParser as _HTMLParser
from pathlib import Path

_DAY_MS = 86400000
_UNIX_EPOCH = _chart_datetime.datetime(1970, 1, 1, tzinfo=_chart_datetime.timezone.utc)
_POINTS_PER_INCH = 72
_MARK_EDGE_MARGIN = 0.5
_BIN_EDGE_RELATIVE_TOLERANCE = 1e-9
# Marks Vega-Lite draws with no x or y axis, by what an Altair chart of them picks instead.
_AXISLESS_MARKS = {'arc': 'slices', 'geoshape': 'shapes'}
# Sentinel inks become theme-aware legend paint after Matplotlib writes its SVG.
_LEGEND_FACE = '#fffffe'
_LEGEND_EDGE = '#000001'
_LEGEND_EDGE_INKED = 'stroke: currentColor; stroke-opacity: 0.15'
_SVG_PAINT_NAMES = frozenset(('color', 'fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color'))
_SVG_FONT_NAMES = frozenset(('font', 'font-family'))
# Consume every quoted attribute so style-looking strings inside other values stay inert.
_SVG_ATTRIBUTES = re.compile(
    r"""(?P<prefix>\s+(?P<name>[^\s=<>/"']+)\s*=\s*)(?P<quote>["'])(?P<value>.*?)(?P=quote)""",
    re.DOTALL)
_CSS_TOKENS = re.compile(r"""\\.|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|/\*.*?\*/|[();]""", re.DOTALL)
# Twice the 96 CSS pixels an SVG inch spans, so rasterized marks stay sharp on high-density screens.
_RASTER_DPI = 192
# Matplotlib's SVG bytes for one collection mark and one line vertex, set low (a plain scatter point
# measured 107) so an estimate past the size cap is past it for certain and the vector save is skipped.
_SVG_BYTES_PER_MARK = 100
_SVG_BYTES_PER_VERTEX = 10
# Shading drawn between values, which frames the plotted values without being one.
_SHADING_COLLECTIONS = frozenset(('FillBetweenPolyCollection',))
# Below this an artist is cheaper as vectors than as an embedded raster of its axes.
_HEAVY_ARTIST_BYTES = 100_000

_chart_owner = contextvars.ContextVar('typerion_chart_owner', default=None)
_chart_figures = {}
_chart_config = None
_chart_spec_json = None
_chart_fonts_ready = False
_plotly_theme_ready = False
_altair_display_ready = False
_original_ipython_display = None


class _ChartDataRefused(ValueError):
    """A figure's plotted values that can't become a table, said in the reader's words."""


# A figure that draws can still hold values its axes can't name, such as a missing date on a date axis.
_UNREADABLE_DATA = "This chart's data can't be shown: its plotted values couldn't be read."


def _chart_temporal_json(value):
    if isinstance(value, (_chart_datetime.date, _chart_datetime.time)):
        return value.isoformat()
    raise TypeError(f'Chart data cannot encode {type(value).__name__}. Share plain data.')


def configure_chart_runtime(config, chart_spec_json):
    """@sideEffect Fix the chart font, palette and spec admission for this interpreter."""
    global _chart_config, _chart_spec_json
    _chart_config = config
    _chart_spec_json = chart_spec_json


def _prepare_plotly():
    """@sideEffect Install page defaults before Express assigns its trace colors."""
    global _plotly_theme_ready
    if _plotly_theme_ready or importlib.util.find_spec('plotly') is None:
        return
    if _chart_config is None:
        raise RuntimeError('The runtime did not configure its chart palette.')
    import plotly.io as pio
    import plotly.graph_objects as go
    from plotly.io._base_renderers import ExternalRenderer

    class TyperionRenderer(ExternalRenderer):
        def render(self, figure):
            chart(go.Figure(figure))

    pio.renderers['typerion'] = TyperionRenderer()
    pio.renderers.default = 'typerion'

    colors = _chart_config['sequentialColors']
    last = len(colors) - 1
    scale = [[index / last, color] for index, color in enumerate(colors)]
    scales = {'sequential': scale, 'sequentialminus': scale, 'diverging': scale}
    pio.templates['typerion'] = go.layout.Template(layout={
        'colorway': _chart_config['categoryColors'], 'colorscale': scales})
    pio.templates.default = 'typerion'
    _plotly_theme_ready = True


def _prepare_altair():
    """@sideEffect Route Altair's display methods without requiring an IPython session."""
    global _altair_display_ready
    if _altair_display_ready or importlib.util.find_spec('altair') is None:
        return
    import altair
    altair.TopLevelMixin.show = chart
    altair.TopLevelMixin.display = chart
    _altair_display_ready = True


async def prepare_matplotlib():
    """@sideEffect Prepare native chart defaults and register Matplotlib's fonts."""
    global _chart_fonts_ready
    _prepare_plotly()
    _prepare_altair()
    if _chart_fonts_ready or importlib.util.find_spec('matplotlib') is None:
        return
    if _chart_config is None:
        raise RuntimeError('The runtime did not configure its chart fonts.')
    from pyodide.http import pyfetch
    from fontTools.ttLib import TTFont
    import matplotlib
    from matplotlib import cycler, font_manager

    _prepare_matplotlib_backend(matplotlib)

    for face in _chart_config['fonts']:
        response = await pyfetch(face['url'], credentials='omit')
        if not response.ok:
            raise RuntimeError('The chart font could not load: ' + face['file'])
        font = TTFont(io.BytesIO(await response.bytes()))
        try:
            font.flavor = None
            path = str(Path('/tmp') / face['file'])
            font.save(path)
        finally:
            font.close()
        font_manager.fontManager.addfont(path)
    for params in (matplotlib.rcParamsDefault, matplotlib.rcParams):
        params['font.sans-serif'] = [_chart_config['fontFamily'], 'DejaVu Sans']
        params['axes.prop_cycle'] = cycler(color=_chart_config['categoryColors'])
        params['legend.facecolor'] = _LEGEND_FACE
        params['legend.edgecolor'] = _LEGEND_EDGE
    _chart_fonts_ready = True


def _prepare_matplotlib_backend(matplotlib):
    """@sideEffect Route pyplot's display requests out of the worker, which has no DOM."""
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.backend_bases import FigureManagerBase

    class FigureManager(FigureManagerBase):
        def show(self):
            _queue_matplotlib(self.canvas.figure)

    class FigureCanvas(FigureCanvasAgg):
        manager_class = FigureManager

    backend = types.ModuleType('typerion_matplotlib_backend')
    backend.FigureCanvas = FigureCanvas
    backend.FigureManager = FigureManager
    backend.show = _show_matplotlib
    sys.modules[backend.__name__] = backend
    matplotlib.use('module://' + backend.__name__)


def _queue_matplotlib(figure):
    """@sideEffect Keep a display request until the cell finishes modifying its figures."""
    owner = _chart_owner.get()
    if owner is None or not owner['is_active']:
        raise RuntimeError('A figure must be shown while its cell body is running.')
    if not any(figure is previous for previous in owner['implicit_figures']):
        owner['implicit_figures'].append(figure)


def _show_matplotlib(*, block=None):
    """@sideEffect Close shown pyplot figures so another plot starts a fresh figure."""
    from matplotlib._pylab_helpers import Gcf
    for manager in Gcf.get_all_fig_managers():
        _queue_matplotlib(manager.canvas.figure)
        Gcf.destroy(manager.num)


def prepare_ipython_display():
    """@sideEffect Capture figures while retaining IPython's display of other values."""
    global _original_ipython_display
    if importlib.util.find_spec('IPython') is None:
        return
    from IPython import display as ipython_display
    if ipython_display.display is not display_matplotlib:
        _original_ipython_display = ipython_display.display
        ipython_display.display = display_matplotlib


def display_matplotlib(*figures, **options):
    """@sideEffect Capture native charts while retaining IPython's display of other values."""
    figure_module = sys.modules.get('matplotlib.figure')
    for figure in figures:
        if figure_module is not None and isinstance(figure, figure_module.Figure):
            if options:
                raise TypeError('Use chart(figure, …) for Matplotlib display options.')
            _queue_matplotlib(figure)
        elif (sys.modules.get('plotly.basedatatypes') is not None
              and isinstance(figure, sys.modules['plotly.basedatatypes'].BaseFigure)):
            chart(figure)
        elif (sys.modules.get('altair') is not None
              and isinstance(figure, sys.modules['altair'].TopLevelMixin)):
            chart(figure)
        elif _original_ipython_display is not None:
            _original_ipython_display(figure, **options)
        else:
            raise TypeError('display supports a Matplotlib figure. Use table(…) or chart(…) for other values.')


def finish_matplotlib(owner, value):
    """@sideEffect Draw requested and newly created figures before the cell reports success."""
    figure_module = sys.modules.get('matplotlib.figure')
    if figure_module is None:
        return False
    is_figure = isinstance(value, figure_module.Figure)
    if is_figure:
        _queue_matplotlib(value)
    from matplotlib._pylab_helpers import Gcf
    managers = Gcf.get_all_fig_managers()
    for manager in managers:
        if manager not in owner['previous_managers']:
            _queue_matplotlib(manager.canvas.figure)
    figures = owner['implicit_figures']
    if owner['face_kind'] is not None:
        if any(figure is not owner.get('charted_figure') for figure in figures):
            raise RuntimeError(_already_shows(owner['face_kind'], 'chart'))
        return is_figure
    if figures:
        if len(figures) == 1:
            chart(figures[0])
        else:
            owner['display'] = _stack_matplotlib(figures)
            owner['face_kind'] = 'chart'
    return is_figure


def _stack_matplotlib(figures):
    """@sideEffect Render figures into one SVG, keeping their names and IDs distinct."""
    import xml.etree.ElementTree as xml
    namespace = 'http://www.w3.org/2000/svg'
    xml.register_namespace('', namespace)
    root = xml.Element('{' + namespace + '}svg', {'role': 'img'})
    width = height = 0
    names = []
    for index, figure in enumerate(figures):
        drawing, _ = _draw_matplotlib(figure, None, None)
        child = xml.fromstring(drawing['markup'])
        if child.attrib.get('aria-label'):
            names.append(child.attrib['aria-label'])
        _, _, child_width, child_height = map(float, child.attrib['viewBox'].split())
        prefix = f'figure_{index}_'
        for element in child.iter():
            if 'id' in element.attrib:
                element.attrib['id'] = prefix + element.attrib['id']
            for name, value in element.attrib.items():
                value = value.replace('url(#', 'url(#' + prefix)
                if name.endswith('href') and value.startswith('#'):
                    value = '#' + prefix + value[1:]
                element.attrib[name] = value
        child.attrib.update({'x': '0', 'y': str(height), 'width': str(child_width),
                             'height': str(child_height)})
        root.append(child)
        width = max(width, child_width)
        height += child_height
    root.attrib['viewBox'] = f'0 0 {width} {height}'
    root.attrib['width'] = f'{width}pt'
    root.attrib['height'] = f'{height}pt'
    root.attrib['aria-label'] = '. '.join(names) if names else 'Matplotlib figures'
    markup = xml.tostring(root, encoding='unicode')
    if len(markup) > _chart_config['svgCap']:
        raise ValueError('The chart SVG exceeds the runtime size cap.')
    return {'kind': 'svg', 'markup': markup}


def begin_chart(cell_name, generation, chart_id):
    """@sideEffect Replace the body's figure while keeping its live reader limits."""
    key = (cell_name, generation)
    previous = _chart_figures.pop(key, None)
    for retired in [held for held in _chart_figures if held[0] == cell_name]:
        del _chart_figures[retired]
    owner = {
        'key': key,
        'chart_id': chart_id,
        'is_active': True,
        'implicit_figures': [],
        'previous_managers': [],
        'display': None,
        'face_kind': None,
        'pending_pick': None,
        'limits': previous['limits'] if previous is not None else None,
    }
    helpers = sys.modules.get('matplotlib._pylab_helpers')
    if helpers is not None:
        owner['previous_managers'] = helpers.Gcf.get_all_fig_managers()
    return owner, _chart_owner.set(owner)


def finish_chart(owner, token, outcome):
    """@sideEffect End author access and retire a failed body's retained figure."""
    owner['is_active'] = False
    helpers = sys.modules.get('matplotlib._pylab_helpers')
    if helpers is not None:
        for manager in helpers.Gcf.get_all_fig_managers():
            if manager not in owner['previous_managers']:
                helpers.Gcf.destroy(manager)
    owner['implicit_figures'].clear()
    owner['previous_managers'].clear()
    owner.pop('charted_figure', None)
    if outcome == 'failed':
        kept = _chart_figures.get(owner['key'])
        if kept is not None and kept['chart_id'] == owner['chart_id']:
            del _chart_figures[owner['key']]
    _chart_owner.reset(token)


def retire_chart(cell_name, generation):
    """@sideEffect Release only the retired incarnation's figure."""
    _chart_figures.pop((cell_name, generation), None)


_FACE_NAMES = {'chart': 'a chart', 'svg': 'an SVG', 'table': 'a table'}


def _already_shows(shown, asked):
    """The sentence for a cell that asks for a second face, worded as TypeScript's."""
    what = 'the second ' if shown == asked else 'the '
    name = 'SVG' if asked == 'svg' else asked
    return f'This cell already shows {_FACE_NAMES[shown]}. Put {what}{name} in its own cell.'


def chart(figure, *, alt=None, zoom=False, pick=None, label=None):
    """Show a Matplotlib, Plotly or Altair chart, optionally retaining Matplotlib axes for zoom.

    @sideEffect Records the current body's figure and its table backing.
    """
    owner = _chart_owner.get()
    if owner is None or not owner['is_active']:
        raise RuntimeError('chart must be called while its cell body is running.')
    if owner['face_kind'] is not None:
        raise RuntimeError(_already_shows(owner['face_kind'], 'chart'))
    figure_module = sys.modules.get('matplotlib.figure')
    plotly_module = sys.modules.get('plotly.basedatatypes')
    is_matplotlib = figure_module is not None and isinstance(figure, figure_module.Figure)
    is_plotly = plotly_module is not None and isinstance(figure, plotly_module.BaseFigure)
    is_altair = type(figure).__module__.startswith('altair') and hasattr(figure, 'to_dict')
    is_spec = (isinstance(figure, dict)
               and figure.get('$schema', _chart_config['vegaLiteSchema']) == _chart_config['vegaLiteSchema']
               and any(key in figure for key in ('mark', 'layer', 'concat', 'hconcat', 'vconcat', 'facet', 'repeat', 'spec'))
               and any(key in figure for key in ('data', 'encoding')))
    if not (is_matplotlib or is_plotly or is_altair or is_spec):
        raise TypeError('chart supports a Matplotlib or Plotly Figure, or an Altair chart.')
    if alt is not None and not isinstance(alt, str):
        raise TypeError("chart's alt must be a string.")
    if not isinstance(zoom, bool):
        raise TypeError("chart's zoom must be True or False.")
    allowed_picks = ('x', 'y', 'xy', 'color', 'point', 'points') if is_plotly else ('x', 'y', 'xy', 'color', 'point')
    if is_altair or is_spec:
        allowed_picks = ('x', 'y', 'xy', 'color', 'point', 'points')
    if pick is not None and pick not in allowed_picks:
        if is_plotly:
            raise ValueError("A Plotly pick must be 'x', 'y', 'xy', 'color', 'point' or 'points'.")
        if is_altair or is_spec:
            raise ValueError("An Altair pick must be 'x', 'y', 'xy', 'color', 'point' or 'points'.")
        raise ValueError("A Matplotlib pick must be 'x', 'y', 'xy', 'color' or 'point'.")
    if label is not None and not isinstance(label, str):
        raise TypeError("A pick's label must be a string.")
    if pick is None and label is not None:
        raise ValueError("chart's label requires a pick.")
    if is_altair or is_spec:
        if zoom:
            raise ValueError('zoom=True is for Matplotlib figures. An Altair chart zooms with .interactive().')
        spec = dict(figure) if is_spec else figure.to_dict()
        spec = _chart_json.loads(_chart_spec_json(_chart_json.dumps(
            spec, allow_nan=False, default=_chart_temporal_json)))
        if pick in ('x', 'y', 'xy'):
            _refuse_axisless_altair_pick(spec, pick)
        if alt is not None:
            spec['description'] = alt
        display = {'kind': 'vega-lite', 'specJson': _chart_json.dumps(spec, allow_nan=False)}
        if pick is not None:
            if pick in ('x', 'y', 'xy', 'color'):
                start = _value_control('chartPick', {
                    'pick': pick, 'label': label, 'specJson': display['specJson'],
                })
                picked = _new_pick(start)
                owner['pending_pick'] = picked
                _attach_chart_rows(owner, spec, display, _altair_rows)
                owner['display'] = display
                owner['face_kind'] = 'chart'
                return picked
            rows = _altair_rows(spec)
            if not rows:
                raise ValueError('An Altair point pick needs inline data rows.')
            field = next(iter(rows[0]))
            converted = to_js(_for_js(rows, set()), create_pyproxies=False, dict_converter=js.Object.fromEntries)
            start = _value_control('chartPick', {
                'pick': pick, 'label': label, 'figure': display, 'rows': converted,
                'source': {'kind': 'vega-lite', 'rowCount': len(rows), 'xField': field},
            })
            owner['face_kind'] = 'chart'
            return _native_point_result(rows, [{'rowCount': len(rows), 'xField': field}], start, pick)
        _attach_chart_rows(owner, spec, display, _altair_rows)
        owner['display'] = display
        owner['face_kind'] = 'chart'
        return
    if is_plotly:
        if zoom:
            raise ValueError('zoom=True is for Matplotlib figures. Plotly figures zoom themselves.')
        from plotly.offline import get_plotlyjs_version
        display = {'kind': 'plotly', 'figureJson': figure.to_json(), 'plotlyVersion': get_plotlyjs_version()}
        if alt is not None:
            display['alt'] = alt
        if pick is None:
            _attach_chart_rows(owner, figure, display, _plotly_rows)
            owner['display'] = display
            owner['face_kind'] = 'chart'
            return
        if pick in ('x', 'y', 'xy', 'color'):
            start = _value_control('chartPick', {
                'pick': pick, 'label': label, 'plotly': display['figureJson'],
            })
            _attach_chart_rows(owner, figure, display, _plotly_rows)
            owner['display'] = display
            owner['face_kind'] = 'chart'
            return _new_pick(start)
        traces = []
        rows = _plotly_rows(figure, traces)
        converted = to_js(_for_js(rows, set()), create_pyproxies=False, dict_converter=js.Object.fromEntries)
        start = _value_control('chartPick', {
            'pick': pick, 'label': label, 'figure': display, 'rows': converted,
            'source': {'kind': 'plotly', 'traces': traces},
        })
        owner['face_kind'] = 'chart'
        return _native_point_result(rows, traces, start, pick)
    owner['charted_figure'] = figure
    axes = figure.get_axes()
    if zoom and any(axis.name != 'rectilinear' for axis in axes):
        raise ValueError('Only rectilinear 2D Matplotlib axes can zoom. Use chart(figure) for this figure.')
    range_state = None if pick in (None, 'point') else {'channels': ('x', 'y') if pick == 'xy' else (pick,)}
    kept = None
    if zoom:
        if not axes:
            raise ValueError('This Matplotlib figure has no plot to zoom.')
        home = {'x': tuple(axes[0].get_xlim()), 'y': tuple(axes[0].get_ylim())}
        kept = {'figure': figure, 'alt': alt, 'home': home, 'limits': None,
                'chart_id': owner['chart_id'], 'pick': pick}
        available = _zoom_axes(figure)
        if not available:
            raise ValueError('This Matplotlib figure has no continuous axis to zoom. Use chart(figure) instead.')
        inherited = owner['limits']
        if inherited is not None:
            _apply_limits(kept, {
                channel: ends for channel, ends in inherited.items()
                if channel in available and _limits_problem(ends, available[channel]['scale']) is None
            })
    if kept is not None and range_state is not None:
        kept['range_state'] = range_state
    display, projection = _draw_matplotlib(figure, alt, kept, range_state=range_state, pick=pick)
    if pick == 'point':
        if isinstance(projection, Exception):
            raise projection
        if not projection or len(display.get('marks', [])) != len(projection):
            raise ValueError("A Matplotlib point pick needs one readable mark per row. Use chart(figure) without pick.")
        rows = projection
        field = axes[0].get_xlabel() or 'x'
        converted = to_js(_for_js(rows, set()), create_pyproxies=False, dict_converter=js.Object.fromEntries)
        start = _value_control('chartPick', {
            'pick': pick, 'label': label, 'figure': display, 'rows': converted,
            'source': {'kind': 'svg', 'rowCount': len(rows), 'xField': field},
        })
        if kept is not None:
            _chart_figures[owner['key']] = kept
        owner['face_kind'] = 'chart'
        return _native_point_result(rows, [{'rowCount': len(rows), 'xField': field}], start, pick)
    def read_projected_rows(_figure):
        if isinstance(projection, Exception):
            raise projection
        return projection
    _attach_chart_rows(owner, figure, display, read_projected_rows)
    if pick is not None:
        start = _value_control('chartPick', {
            'pick': pick, 'label': label, 'axes': range_state['axes']
        })
        owner['display'] = display
        if kept is not None:
            _chart_figures[owner['key']] = kept
        owner['face_kind'] = 'chart'
        return _new_pick(start)
    if kept is not None:
        _chart_figures[owner['key']] = kept
    owner['display'] = display
    owner['face_kind'] = 'chart'



def _native_point_result(rows, traces, start, pick):
    """Read the broker's indices against this body's original rows."""
    parts = start['pick']
    part = parts[0] if parts else {'kind': 'all'}
    if pick == 'point':
        point = part.get('point') if part.get('kind') == 'point' else None
        index = point['index'] if point is not None and point.get('series') == 0 else None
        row = rows[index] if index is not None and 0 <= index < len(rows) else None
        offset = 0
        x = None
        if row is not None:
            for trace in traces:
                offset += trace['rowCount']
                if index < offset:
                    x = row.get(trace.get('xField'))
                    break
        return _new_pick({'kind': 'point', 'isPicked': row is not None, 'row': row, 'x': x})
    points = part.get('points', []) if part.get('kind') == 'points' else []
    indices = {point['index'] for point in points if point.get('series') == 0}
    selected = [row for index, row in enumerate(rows) if index in indices]
    _remember_table_columns(selected, start['columns'])
    return _new_pick({'kind': 'points', 'rows': selected})

def redraw_chart(cell_name, generation, chart_id, limits=None):
    """Redraw a retained figure without evaluating its author's body.

    @sideEffect Mutates the retained figure's limits and draws SVG.
    """
    kept = _chart_figures.get((cell_name, generation))
    if kept is None or kept['chart_id'] != chart_id:
        return None
    figure = kept['figure']
    previous = _capture_axes(figure)
    previous_limits = kept['limits']
    cell_token = _running_cell.set(cell_name)
    generation_token = _running_generation.set(generation)
    try:
        _apply_limits(kept, limits)
        result, _ = _draw_matplotlib(figure, kept['alt'], kept,
                                     range_state=kept.get('range_state'), pick=kept.get('pick'))
        return result
    except BaseException as error:
        kept['limits'] = previous_limits
        _restore_axes(previous)
        return {'error': _format(error)}
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
        _running_cell.reset(cell_token)
        _running_generation.reset(generation_token)


def _capture_axes(figure):
    """The affected shared axes each keep their own limits and autoscale flag."""
    primary = figure.get_axes()[0]
    captured = {}
    for channel in ('x', 'y'):
        shared = primary.get_shared_x_axes() if channel == 'x' else primary.get_shared_y_axes()
        captured[channel] = [
            (axis,
             tuple(axis.get_xlim() if channel == 'x' else axis.get_ylim()),
             axis.get_autoscalex_on() if channel == 'x' else axis.get_autoscaley_on())
            for axis in shared.get_siblings(primary)
        ]
    return captured


def _restore_axes(captured):
    """@sideEffect Restore shared axes without invoking authored limit-change callbacks."""
    for channel, axes in captured.items():
        for axis, limits, autoscale in axes:
            setter = axis.set_xlim if channel == 'x' else axis.set_ylim
            setter(*limits, emit=False, auto=autoscale)


def _apply_limits(kept, limits):
    """@sideEffect Apply validated reader limits and restore omitted channels home."""
    axis = kept['figure'].get_axes()[0]
    available = _zoom_axes(kept['figure'])
    wanted = {} if limits is None else {channel: ends for channel, ends in limits.items() if ends is not None}
    for channel, ends in wanted.items():
        if channel not in available:
            raise ValueError('A categorical axis cannot be zoomed.')
        problem = _limits_problem(ends, available[channel]['scale'])
        if problem is not None:
            raise ValueError(problem)
    for channel in ('x', 'y'):
        ends = wanted.get(channel)
        values = kept['home'][channel]
        if ends is not None:
            origin = _axis_date_origin(axis, channel)
            values = ends if origin is None else (
                ends[0] / _DAY_MS + origin, ends[1] / _DAY_MS + origin)
        (axis.set_xlim if channel == 'x' else axis.set_ylim)(*values)
    kept['limits'] = {channel: list(ends) for channel, ends in wanted.items()} if wanted else None


def _limits_problem(ends, scale):
    if len(ends) != 2 or not all(math.isfinite(value) for value in ends) or ends[0] == ends[1]:
        return 'Chart limits must be two distinct finite numbers.'
    if scale == 'log' and any(value <= 0 for value in ends):
        return 'A logarithmic axis needs positive limits.'
    return None


def _zoom_axes(figure):
    axis = figure.get_axes()[0]
    result = {}
    for channel in ('x', 'y'):
        side = axis.xaxis if channel == 'x' else axis.yaxis
        if getattr(side.get_units(), '_mapping', None) is not None:
            continue
        scale = axis.get_xscale() if channel == 'x' else axis.get_yscale()
        if scale not in ('linear', 'log'):
            raise ValueError('Zoom supports linear and logarithmic axes. Use chart(figure) for this scale.')
        limits = axis.get_xlim() if channel == 'x' else axis.get_ylim()
        origin = _axis_date_origin(axis, channel)
        if origin is None:
            domain = [float(value) for value in limits]
        else:
            domain = [float((value - origin) * _DAY_MS) for value in limits]
        if not all(math.isfinite(value) for value in domain) or domain[0] == domain[1]:
            raise ValueError('A zoomable axis needs distinct finite limits.')
        if scale == 'log' and any(value <= 0 for value in domain):
            raise ValueError('A logarithmic axis needs positive limits.')
        result[channel] = {'kind': 'continuous', 'domain': domain, 'scale': scale}
    return result


def _axis_date_origin(axis, channel):
    """The Unix epoch's Matplotlib coordinate, or `None` for a non-date axis.

    @sideEffect Resolve Matplotlib's configured epoch only for a date axis.
    """
    side = axis.xaxis if channel == 'x' else axis.yaxis
    converter = side.get_converter() if hasattr(side, 'get_converter') else side.converter
    if converter is None or 'Date' not in type(converter).__name__:
        return None
    from matplotlib.dates import date2num
    return float(date2num(_UNIX_EPOCH))


def _zoom_map(kept):
    figure = kept['figure']
    axis = figure.get_axes()[0]
    points = _POINTS_PER_INCH / figure.dpi
    height = figure.get_figheight() * _POINTS_PER_INCH
    left, bottom, width, tall = axis.get_window_extent().bounds
    result = {
        'box': {'left': float(left * points), 'top': float(height - (bottom + tall) * points),
                'width': float(width * points), 'height': float(tall * points)},
        'isZoomed': bool(kept['limits']),
    }
    box = result['box']
    if not all(math.isfinite(value) for value in box.values()) or box['width'] <= 0 or box['height'] <= 0:
        raise ValueError('A zoomable figure needs finite positive plot geometry.')
    for channel, metadata in _zoom_axes(figure).items():
        ends = axis.get_xlim() if channel == 'x' else axis.get_ylim()
        other = (axis.get_ylim() if channel == 'x' else axis.get_xlim())[0]
        placed = []
        for value in ends:
            x, y = axis.transData.transform((value, other) if channel == 'x' else (other, value))
            placed.append(float(x * points if channel == 'x' else height - y * points))
        if not all(math.isfinite(value) for value in placed) or placed[0] == placed[1]:
            raise ValueError('A zoomable axis needs distinct finite plot positions.')
        result[channel] = {**metadata, 'range': placed}
    return result


def _attach_chart_rows(owner, figure, display, read_rows=None):
    """Back the figure with every value it plots, or say on the figure why its data can't be shown.

    @sideEffect Registers the rows as the cell's table backing, or sets `display['dataError']`.
    """
    try:
        rows = (read_rows or _matplotlib_rows)(figure)
    except _ChartDataRefused as refusal:
        display['dataError'] = str(refusal)
        return
    except Exception:
        display['dataError'] = _UNREADABLE_DATA
        return
    if not rows:
        return
    converted = to_js(_for_js(rows, set()), create_pyproxies=False, dict_converter=js.Object.fromEntries)
    try:
        owner['prepare_table'](converted)()
    except JsException as error:
        # A table's caps refuse with a range error. Anything else is ours, and fails the cell.
        if error.js_error.name != 'RangeError':
            raise
        display['dataError'] = str(error.js_error.message)


def _refuse_axisless_altair_pick(spec, pick):
    """Refuse an axis pick on a pie or a map in Python's spelling, before the chart draws."""
    layers = spec.get('layer') if isinstance(spec.get('layer'), list) else []
    mark = next((node.get('mark') for node in [spec, *layers] if isinstance(node, dict) and 'mark' in node), None)
    mark_type = mark.get('type') if isinstance(mark, dict) else mark
    marks = _AXISLESS_MARKS.get(mark_type)
    if marks is None:
        return
    raise ValueError(
        f"An Altair {mark_type} chart has no {pick[0]} axis to pick along. "
        f"It picks its {marks}: pick='point' for one, or pick='points' for several."
    )


def _altair_rows(spec):
    data = spec.get('data') or {}
    rows = data.get('values')
    if rows is None and isinstance(data.get('name'), str):
        rows = (spec.get('datasets') or {}).get(data['name'])
    return [row for row in rows or [] if isinstance(row, dict)]


_PLOTLY_TEMPLATE_FIELD = re.compile(
    r'^(?P<name>[^=]+)=(?:%\{(?P<field>x|y|z|customdata\[(?P<index>\d+)\])(?::[^}]*)?\}|(?P<literal>[^%]*))$')
_PLOTLY_NAMED_FIELD = re.compile(r'(?:^|<br>)(?P<name>[^=<]+)=%\{(?P<field>[a-z]+)(?::[^}]*)?\}')


def _plotly_values(values):
    if values is None:
        return None
    if getattr(values, 'dtype', None) is not None and values.dtype.kind == 'M':
        return values.astype('datetime64[us]').tolist()
    if hasattr(values, 'tolist'):
        return values.tolist()
    return list(values)


def _plotly_word(value):
    if isinstance(value, _chart_datetime.datetime):
        return value.isoformat()
    if isinstance(value, _chart_datetime.date):
        return value.isoformat()
    return value


def _plotly_title(title, fallback):
    text = getattr(title, 'text', None)
    return text if isinstance(text, str) and text.strip() else fallback


def _plotly_link_names(values, labels):
    if values is None:
        return None
    names = []
    for value in values:
        name = str(value)
        if isinstance(value, (int, float)) and math.isfinite(value) and value == int(value):
            at = int(value)
            if 0 <= at < len(labels) and labels[at] is not None:
                name = labels[at]
        names.append(name)
    return names


def _plotly_rows(figure, source=None):
    traces = list(figure.data)
    layout = figure.layout
    template_layout = getattr(getattr(layout, 'template', None), 'layout', None)
    legend = _plotly_title(layout.legend.title, 'series')
    rows = []
    word = _plotly_word
    if source is not None:
        word = lambda value: value
    for trace in traces:
        kind = trace.type
        if source is not None and kind not in ('pie', 'scatter', 'scattergl', 'scattergeo', 'choropleth', 'treemap'):
            raise ValueError("Chart picks don't support the Plotly trace type " + str(kind) + '. Use chart(figure) without pick.')
        first = len(rows)
        x_field = None
        if kind == 'sankey':
            links = trace.link
            labels = _plotly_values(trace.node.label) or []
            columns = [('From', _plotly_link_names(_plotly_values(links.source), labels)),
                       ('To', _plotly_link_names(_plotly_values(links.target), labels)),
                       ('Value', _plotly_values(links.value))]
        elif kind == 'pie':
            named = {match.group('field'): match.group('name').strip()
                     for match in _PLOTLY_NAMED_FIELD.finditer(trace.hovertemplate or '')}
            columns = [(named.get('label', 'Label'), _plotly_values(trace.labels)),
                       (named.get('value', 'Value'), _plotly_values(trace.values))]
            x_field = columns[0][0] if columns[0][1] is not None else None
        elif source is not None and kind in ('scattergeo', 'choropleth', 'treemap'):
            named = {match.group('field'): match.group('name').strip()
                     for match in _PLOTLY_NAMED_FIELD.finditer(trace.hovertemplate or '')}
            fields = {
                'scattergeo': (('lon', 'lon', 'Longitude'), ('lat', 'lat', 'Latitude'),
                               ('locations', 'location', 'Location')),
                'choropleth': (('locations', 'location', 'Location'), ('z', 'z', 'Value')),
                'treemap': (('labels', 'label', 'Label'), ('parents', 'parent', 'Parent'),
                            ('values', 'value', 'Value'), ('ids', 'id', 'Id')),
            }[kind]
            columns = [(named.get(field, fallback), _plotly_values(getattr(trace, attribute, None)))
                       for attribute, field, fallback in fields]
            preferred = 'locations'
            if kind == 'treemap':
                preferred = 'labels'
            elif kind == 'scattergeo' and getattr(trace, 'lon', None) is not None:
                preferred = 'lon'
            x_field = next((name for (attribute, _, _), (name, values) in zip(fields, columns)
                            if attribute == preferred and values is not None), None)
        elif kind in ('scatter', 'scattergl', 'scatter3d', 'bar'):
            trace_titles = {}
            for axis in ('x', 'y', 'z'):
                if kind == 'scatter3d':
                    scene = getattr(layout, trace.scene or 'scene', None)
                    axis_layout = getattr(scene, axis + 'axis', None)
                    template_scene = getattr(template_layout, trace.scene or 'scene', None)
                    template_axis = getattr(template_scene, axis + 'axis', None)
                else:
                    reference = getattr(trace, axis + 'axis', None) or axis
                    axis_layout = getattr(layout, axis + 'axis' + reference[1:], None)
                    template_axis = getattr(template_layout, axis + 'axis' + reference[1:], None)
                fallback = _plotly_title(getattr(template_axis, 'title', None), axis)
                trace_titles[axis] = _plotly_title(getattr(axis_layout, 'title', None), fallback)
            fields, shared = {}, {}
            for part in (trace.hovertemplate or '').replace('<extra></extra>', '').split('<br>'):
                match = _PLOTLY_TEMPLATE_FIELD.match(part.strip())
                if match is not None:
                    if match.group('field') is None:
                        shared[match.group('name')] = match.group('literal')
                    else:
                        fields[match.group('field')] = match.group('name')
            columns = [(fields.get(axis, trace_titles[axis]), _plotly_values(getattr(trace, axis, None)))
                       for axis in ('x', 'y', 'z') if hasattr(trace, axis)]
            x_values = columns[0][1] if columns and hasattr(trace, 'x') else None
            x_field = fields.get('x', trace_titles['x']) if x_values is not None and len(x_values) > 0 else None
            custom = _plotly_values(getattr(trace, 'customdata', None))
            count = max((len(values) for _, values in columns if values is not None), default=0)
            for index in range(count):
                entries = list(shared.items()) if shared else ([(legend, trace.name)] if len(traces) > 1 else [])
                entries.extend((name, word(values[index])) for name, values in columns
                               if values is not None and index < len(values))
                marks = custom[index] if custom is not None and index < len(custom) else None
                if isinstance(marks, (list, tuple)):
                    entries.extend((fields.get('customdata[' + str(at) + ']', 'customdata ' + str(at)),
                                    word(value)) for at, value in enumerate(marks))
                rows.append(_matplotlib_row(entries))
            if source is not None:
                metadata = {'rowCount': len(rows) - first}
                if x_field is not None:
                    metadata['xField'] = x_field
                source.append(metadata)
            continue
        else:
            raise _ChartDataRefused("This chart's data can't be shown for the Plotly trace type " + str(kind) + '.')
        count = max((len(values) for _, values in columns if values is not None), default=0)
        custom = None
        custom_names = {}
        if source is not None:
            custom = _plotly_values(getattr(trace, 'customdata', None))
            for part in (trace.hovertemplate or '').replace('<extra></extra>', '').split('<br>'):
                match = _PLOTLY_TEMPLATE_FIELD.match(part.strip())
                if match is not None and match.group('field') is not None:
                    custom_names[match.group('field')] = match.group('name')
        for index in range(count):
            entries = [(name, word(values[index]) if values is not None and index < len(values) else None)
                       for name, values in columns]
            if len(traces) > 1:
                entries.insert(0, (legend, trace.name))
            marks = custom[index] if custom is not None and index < len(custom) else None
            if isinstance(marks, (list, tuple)):
                entries.extend((custom_names.get('customdata[' + str(at) + ']', 'customdata ' + str(at)),
                                word(value)) for at, value in enumerate(marks))
            rows.append(_matplotlib_row(entries))
        if source is not None:
            metadata = {'rowCount': len(rows) - first}
            if x_field is not None:
                metadata['xField'] = x_field
            source.append(metadata)
    return rows


def _matplotlib_rows(figure):
    return _matplotlib_projection(figure)[0]


def _matplotlib_range_map(figure, channels):
    """Read bound axes in the final saved drawing, including panels on the same scales."""
    axes = figure.get_axes()
    if not axes:
        raise ValueError('This Matplotlib figure has no plot to pick along.')
    primary = axes[0]
    if primary.name != 'rectilinear':
        raise ValueError('Only rectilinear 2D Matplotlib axes can be picked. Use chart(figure) without pick for this figure.')
    points = _POINTS_PER_INCH / figure.dpi
    height = figure.get_figheight() * _POINTS_PER_INCH
    mapping = {'box': _matplotlib_plot_box(primary, points, height)}
    if channels == ('color',):
        legend = _matplotlib_legend(figure, primary)
        mapping['legend'] = {
            'categories': legend['categories'], 'colors': legend['colors'], 'extent': 'box'
        }
        return mapping, [legend]
    descriptions = []
    for channel in channels:
        mapping[channel], description = _matplotlib_range_axis(primary, channel, points, height)
        descriptions.append(description)
    signature = tuple(_matplotlib_axis_key(primary, channel) for channel in channels)
    panels = []
    for axis in axes[1:]:
        if axis.name != 'rectilinear' or tuple(_matplotlib_axis_key(axis, channel) for channel in channels) != signature:
            continue
        if len(panels) >= _chart_config['pickBandCountCap']:
            raise ValueError('This chart has too many panels to pick.')
        panels.append(_matplotlib_plot_box(axis, points, height))
    if panels:
        mapping['panels'] = panels
    return mapping, descriptions


def _matplotlib_legend(figure, axis):
    """The drawn legend owns its order and labels, including an author's explicit handles."""
    from matplotlib.colors import to_hex
    legend = axis.get_legend()
    if legend is None and figure.legends:
        legend = figure.legends[0]
    if legend is None:
        handles, labels = axis.get_legend_handles_labels()
        title = 'Series'
    else:
        handles = legend.legend_handles
        labels = [text.get_text() for text in legend.get_texts()]
        title = legend.get_title().get_text() or 'Series'
    if not labels:
        raise ValueError("pick='color' needs named series. Give each one a label, as plot(x, y, label='Rain') does, or use pick='x' or 'y'.")
    return {
        'channel': 'color', 'kind': 'category', 'title': title, 'categories': list(labels),
        'isOrdered': False, 'colors': [to_hex(_matplotlib_legend_color(handle)) for handle in handles]
    }


def _matplotlib_legend_color(handle):
    if hasattr(handle, 'get_color') and not hasattr(handle, 'get_offsets'):
        return handle.get_color()
    if hasattr(handle, 'patches') and handle.patches:
        return handle.patches[0].get_facecolor()
    for name in ('get_facecolor', 'get_edgecolor'):
        if not hasattr(handle, name):
            continue
        color = getattr(handle, name)()
        if not len(color):
            continue
        return color[0] if getattr(color, 'ndim', 1) > 1 else color
    raise ValueError("This legend's color cannot be read. Use pick='x' or 'y', or chart(figure) without pick.")


def _matplotlib_plot_box(axis, points, height):
    left, bottom, width, tall = axis.get_window_extent().bounds
    box = {'left': float(left * points), 'top': float(height - (bottom + tall) * points),
           'width': float(width * points), 'height': float(tall * points)}
    if not all(math.isfinite(value) for value in box.values()) or box['width'] <= 0 or box['height'] <= 0:
        raise ValueError('A chart pick needs finite positive plot geometry.')
    return box


def _matplotlib_axis_key(axis, channel):
    side = axis.xaxis if channel == 'x' else axis.yaxis
    limits = axis.get_xlim() if channel == 'x' else axis.get_ylim()
    scale = axis.get_xscale() if channel == 'x' else axis.get_yscale()
    categories = getattr(side.get_units(), '_mapping', None)
    return (tuple(limits), scale, tuple(categories.items()) if categories else None,
            _axis_date_origin(axis, channel))


def _matplotlib_range_axis(axis, channel, points, height):
    side = axis.xaxis if channel == 'x' else axis.yaxis
    title = (axis.get_xlabel() if channel == 'x' else axis.get_ylabel()) or channel
    if _utf16_length(title) > _chart_config['controlLabelCap']:
        raise ValueError('A chart pick axis title exceeds the control label limit.')
    limits = axis.get_xlim() if channel == 'x' else axis.get_ylim()
    other = (axis.get_ylim() if channel == 'x' else axis.get_xlim())[0]
    def place(value):
        x, y = axis.transData.transform((value, other) if channel == 'x' else (other, value))
        return float(x * points if channel == 'x' else height - y * points)
    categories = getattr(side.get_units(), '_mapping', None)
    if categories:
        if (len(categories) > _chart_config['pickBandCountCap']
                or sum(_utf16_length(name) for name in categories) > _chart_config['pickMetadataCap']):
            raise ValueError('A chart pick category axis exceeds the metadata limit.')
        ordered = sorted(categories.items(), key=lambda item: item[1])
        bands = [
            {'category': name, 'start': place(at - 0.5), 'end': place(at + 0.5)}
            for name, at in ordered
        ]
        return {'kind': 'bands', 'bands': bands}, {
            'channel': channel, 'kind': 'category', 'title': title,
            'categories': [name for name, _ in ordered], 'isOrdered': False
        }
    scale = axis.get_xscale() if channel == 'x' else axis.get_yscale()
    if scale not in ('linear', 'log'):
        raise ValueError('A chart pick supports linear, logarithmic or categorical axes.')
    low, high = sorted(float(value) for value in limits)
    origin = _axis_date_origin(axis, channel)
    domain = [low, high] if origin is None else [(value - origin) * _DAY_MS for value in (low, high)]
    problem = _limits_problem(domain, scale)
    if problem is not None:
        raise ValueError(problem)
    mapping = {'kind': 'continuous', 'domain': domain, 'range': [place(low), place(high)],
               'scale': scale}
    bins = _matplotlib_bins(axis, channel)
    if bins is not None:
        edges = bins if origin is None else [(value - origin) * _DAY_MS for value in bins]
        mapping['bins'] = {'edges': edges, 'closed': 'start'}
    first, last, is_days = _matplotlib_axis_extent(axis, channel, (low, high), origin)
    if origin is not None:
        return mapping, {'channel': channel, 'kind': 'time', 'title': title,
                         'extent': [round((first - origin) * _DAY_MS),
                                    round((last - origin) * _DAY_MS)],
                         'isDays': is_days}
    extent = [first, last] if bins is None else [bins[0], bins[-1]]
    description = {'channel': channel, 'kind': 'number', 'title': title, 'extent': extent}
    if bins is not None:
        description['bins'] = mapping['bins']
    return mapping, description


def _matplotlib_axis_extent(axis, channel, limits, origin):
    first = last = None
    is_days = True
    for raw in _matplotlib_plotted_values(axis, channel):
        value = float(raw)
        if not math.isfinite(value):
            continue
        first = value if first is None else min(first, value)
        last = value if last is None else max(last, value)
        if origin is not None and round((value - origin) * _DAY_MS) % _DAY_MS != 0:
            is_days = False
    if first is None:
        return limits[0], limits[1], is_days
    if origin is not None:
        return first, last, is_days
    return _clean_edge(first, last - first), _clean_edge(last, last - first), is_days


def _clean_edge(value, span):
    """An end within a millionth of its axis from a round number, as `hexbin` pads its grid, is that number."""
    if not math.isfinite(span) or span <= 0:
        return value
    snapped = round(value, 3 - math.floor(math.log10(span)))
    # Adding zero turns a snapped -0.0 into 0.0, which reads as zero.
    return snapped + 0.0 if abs(value - snapped) <= span * 1e-6 else value


def _matplotlib_data_lines(axis):
    """The lines that plot values. A reference line, as `axhline` draws, spans the axes and holds none."""
    return [line for line in axis.get_lines() if line.get_transform() == axis.transData]


def _matplotlib_data_collections(axis):
    """The collections that plot values. A shaded band, as `fill_between` draws, frames them instead."""
    return [collection for collection in axis.collections
            if type(collection).__name__ not in _SHADING_COLLECTIONS]


def _matplotlib_plotted_values(axis, channel):
    index = 0 if channel == 'x' else 1
    for line in _matplotlib_data_lines(axis):
        yield from line.get_xdata(orig=False) if channel == 'x' else line.get_ydata(orig=False)
    for collection in _matplotlib_data_collections(axis):
        if hasattr(collection, 'levels') and hasattr(collection, 'filled'):
            for path in collection.get_paths():
                if len(path.vertices):
                    yield from path.vertices[:, index]
            continue
        offsets = collection.get_offsets()
        if offsets.ndim == 2 and len(offsets):
            yield from offsets[:, index]


def _matplotlib_bins(axis, channel):
    from matplotlib.patches import Rectangle
    spans = sorted(
        (patch.get_x(), patch.get_x() + patch.get_width()) if channel == 'x'
        else (patch.get_y(), patch.get_y() + patch.get_height())
        for patch in axis.patches if isinstance(patch, Rectangle)
    )
    if len(spans) < 2:
        return None
    if len(spans) + 1 > _chart_config['pickMetadataCap']:
        raise ValueError('A chart pick bin axis exceeds the metadata limit.')
    reach = spans[-1][1] - spans[0][0]
    if any(abs(start - spans[index][1]) > reach * _BIN_EDGE_RELATIVE_TOLERANCE
           for index, (start, _end) in enumerate(spans[1:])):
        return None
    return [float(spans[0][0])] + [float(end) for _start, end in spans]


def _matplotlib_projection(figure, include_marks=False, clipped=False, value_mode='display'):
    axes = figure.get_axes()
    if not axes:
        return [], {'marks': []}
    ax = axes[0]
    if ax.name == '3d':
        return _matplotlib_rows_3d(ax), {'marksError': "Details aren't available for this 3D chart."}
    if (ax.images or any(type(patch).__name__ != 'Rectangle' or patch.get_angle() != 0
                         or patch.get_data_transform() != ax.transData for patch in ax.patches)
            or any(not _check_collection_projection(collection, ax)
                   for collection in _matplotlib_data_collections(ax))):
        raise _ChartDataRefused("This chart's data can't be shown: its plotted geometry isn't supported.")

    titles = (ax.get_xlabel() or 'x', ax.get_ylabel() or 'y')
    readers = (_matplotlib_values(ax.xaxis, value_mode), _matplotlib_values(ax.yaxis, value_mode))
    drawn = []
    for line in _matplotlib_data_lines(ax):
        series = _matplotlib_series(line.get_label())
        drawn.extend((series, float(x), float(y), None, None)
                     for x, y in zip(line.get_xdata(orig=False), line.get_ydata(orig=False)))
    for collection in _matplotlib_data_collections(ax):
        if hasattr(collection, 'levels') and hasattr(collection, 'filled'):
            drawn.extend((series, x, y, None, color)
                         for series, x, y, color in _matplotlib_contour_rows(collection))
            continue
        offsets = collection.get_offsets()
        series = _matplotlib_series(collection.get_label())
        colors = _matplotlib_colorbar_values(collection, len(offsets))
        for index, (x, y) in enumerate(offsets):
            color = None if colors is None else (colors[0], float(colors[1][index]))
            drawn.append((series, float(x), float(y), None, color))
    owners = {id(patch): container for container in ax.containers
              for patch in getattr(container, 'patches', ())}
    for patch in ax.patches:
        if type(patch).__name__ == 'Rectangle':
            container = owners.get(id(patch))
            series = _matplotlib_series(container.get_label()) if container is not None else None
            x, y = patch.get_x(), patch.get_y()
            width, height = patch.get_width(), patch.get_height()
            corners = ((x, y), (x + width, y + height))
            if getattr(container, 'orientation', None) == 'horizontal':
                drawn.append((series, x + width, y + height / 2, corners, None))
            else:
                drawn.append((series, x + width / 2, y + height, corners, None))

    has_series = _matplotlib_names_series(ax, (series for series, _, _, _, _ in drawn))
    read = [(readers[0](x), readers[1](y)) for _, x, y, _, _ in drawn]
    rows = []
    for (series, _, _, _, color), values in zip(drawn, read):
        fields = [('series', series)] if has_series else []
        fields.extend(zip(titles, values))
        if color is not None:
            fields.append(color)
        rows.append(_matplotlib_row(fields))
    if not include_marks:
        return rows, None
    try:
        places = [_hover_digits([values[index] for values in read]) for index in (0, 1)]
        color_places = _hover_digits([color[1] for *_, color in drawn if color is not None])
        marks = _matplotlib_marks(figure, ax, drawn, read, titles, places, color_places, has_series, clipped)
        return rows, marks
    except Exception:
        return rows, {'marksError': "This chart's details can't be shown: its plotted geometry couldn't be read."}


def _check_collection_projection(collection, axis):
    if hasattr(collection, 'levels') and hasattr(collection, 'filled'):
        return True
    if type(collection).__name__ not in ('PathCollection', 'PolyCollection'):
        return False
    offsets = collection.get_offset_transform()
    if offsets == axis.transData:
        return True
    # Hexbin centers are data coordinates. Its polygon carries the translation separately.
    from matplotlib.transforms import AffineDeltaTransform
    return (type(collection).__name__ == 'PolyCollection'
            and axis.transData.is_affine
            and collection.get_transform() == axis.transData
            and isinstance(offsets, AffineDeltaTransform)
            and offsets == AffineDeltaTransform(axis.transData))


def _hover_digits(values):
    numbers = [value for value in values
               if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)]
    if not numbers:
        return 6
    spread = (max(numbers) - min(numbers)) or max(abs(value) for value in numbers)
    if spread == 0:
        return 0
    return min(6, max(0, -math.floor(math.log10(spread / 5))) + 1)


def _hover_word(value, places):
    if isinstance(value, _chart_datetime.date):
        value = value.isoformat()
    if isinstance(value, str) and len(value) == 10 and value[4] == '-' and value[7] == '-':
        try:
            return _chart_datetime.date.fromisoformat(value).strftime('%b %d, %Y')
        except ValueError:
            pass
    if isinstance(value, float) and math.isfinite(value):
        rounded = round(value, places)
        return str(int(rounded)) if rounded.is_integer() else repr(rounded)
    return str(value)


def _utf16_length(text):
    return sum(2 if ord(char) > 0xffff else 1 for char in text)


def _matplotlib_marks(figure, ax, drawn, read, titles, places, color_places, has_series, clipped):
    points = _POINTS_PER_INCH / figure.dpi
    height = figure.get_figheight() * _POINTS_PER_INCH
    left, bottom, width, tall = ax.get_window_extent().bounds
    bounds = (left * points, height - (bottom + tall) * points, width * points, tall * points)

    def place(x, y):
        px, py = ax.transData.transform((x, y))
        return [float(px * points), float(height - py * points)]

    marks = []
    text_length = 0
    for (series, x, y, corners, color), values in zip(drawn, read):
        if not math.isfinite(x) or not math.isfinite(y):
            continue
        position = place(x, y)
        if not all(math.isfinite(value) for value in position):
            continue
        if clipped and not (bounds[0] - _MARK_EDGE_MARGIN <= position[0] <= bounds[0] + bounds[2] + _MARK_EDGE_MARGIN
                            and bounds[1] - _MARK_EDGE_MARGIN <= position[1] <= bounds[1] + bounds[3] + _MARK_EDGE_MARGIN):
            continue
        lines = [series] if has_series and series else []
        lines.extend(title + ': ' + _hover_word(value, digits)
                     for title, value, digits in zip(titles, values, places))
        if color is not None:
            lines.append(color[0] + ': ' + _hover_word(color[1], color_places))
        text_length += sum(_utf16_length(line) for line in lines)
        if (len(marks) >= _chart_config['markCountCap']
                or len(lines) > _chart_config['markLinesCap']
                or any(_utf16_length(line) > _chart_config['textCap'] for line in lines)
                or text_length > _chart_config['marksTextCap']):
            return {'marksError': "This chart's details can't be shown: its marks exceed the runtime limits."}
        mark = {'x': position[0], 'y': position[1], 'lines': lines}
        if corners is not None:
            box = place(*corners[0]) + place(*corners[1])
            if not all(math.isfinite(value) for value in box):
                return {'marksError': "This chart's details can't be shown: its plotted geometry couldn't be read."}
            mark['box'] = box
        marks.append(mark)
    return {'marks': marks}


def _matplotlib_rows_3d(ax):
    titles = (ax.get_xlabel() or 'x', ax.get_ylabel() or 'y', ax.get_zlabel() or 'z')
    drawn = []
    for line in ax.get_lines():
        series = _matplotlib_series(line.get_label())
        drawn.extend((series, point) for point in zip(*line.get_data_3d()))
    for collection in ax.collections:
        points = getattr(collection, '_offsets3d', None)
        if points is not None:
            series = _matplotlib_series(collection.get_label())
            drawn.extend((series, point) for point in zip(*points))
    has_series = _matplotlib_names_series(ax, (series for series, _ in drawn))
    rows = []
    for series, point in drawn:
        fields = [('series', series)] if has_series else []
        fields.extend((title, round(float(value), 6)) for title, value in zip(titles, point))
        rows.append(_matplotlib_row(fields))
    return rows


def _matplotlib_row(fields):
    row = {}
    for name, value in fields:
        if name in row:
            raise _ChartDataRefused(f"This chart's data can't be shown: two columns are named {name}.")
        row[name] = value
    return row


def _matplotlib_series(label):
    return None if label.startswith('_') else label


def _matplotlib_names_series(ax, series):
    return len({name for name in series if name is not None}) > 1 or ax.get_legend() is not None


def _matplotlib_colorbar_values(collection, count):
    colorbar = getattr(collection, 'colorbar', None)
    label = colorbar.ax.get_ylabel() if colorbar is not None else ''
    values = collection.get_array()
    if not label or values is None or len(values) != count:
        return None
    return label, values


def _matplotlib_contour_rows(contours):
    colorbar = getattr(contours, 'colorbar', None)
    label = (colorbar.ax.get_ylabel() if colorbar is not None else '') or 'Level'
    levels = [float(level) for level in contours.levels]
    places = _matplotlib_level_digits(levels)
    drawn = []
    for index, path in enumerate(contours.get_paths()):
        if contours.filled and index + 1 >= len(levels):
            break
        word = _matplotlib_level_word(levels[index], places)
        if contours.filled:
            word += ' \u2013 ' + _matplotlib_level_word(levels[index + 1], places)
        rings = path.to_polygons(closed_only=contours.filled)
        areas = [_matplotlib_ring_area(ring) for ring in rings]
        outer = max(areas, key=abs, default=0)
        for ring, area in zip(rings, areas):
            if len(ring) >= 3 and area * outer > 0:
                drawn.append((None, float(ring[:, 0].mean()), float(ring[:, 1].mean()), (label, word)))
    return drawn


def _matplotlib_ring_area(ring):
    xs, ys = ring[:, 0], ring[:, 1]
    return float((xs * ys.take(range(1, len(ys) + 1), mode='wrap')
                  - ys * xs.take(range(1, len(xs) + 1), mode='wrap')).sum()) / 2


def _matplotlib_level_digits(values):
    numbers = [value for value in values if math.isfinite(value)]
    if not numbers:
        return 6
    spread = (max(numbers) - min(numbers)) or max(abs(value) for value in numbers)
    if spread == 0:
        return 0
    return min(6, max(0, -math.floor(math.log10(spread / 5))) + 1)


def _matplotlib_level_word(value, places):
    rounded = round(value, places)
    return str(int(rounded)) if rounded.is_integer() else repr(rounded)


def _matplotlib_values(side, value_mode='display'):
    mapping = getattr(side.get_units(), '_mapping', None)
    if mapping:
        names = {position: name for name, position in mapping.items()}
        return lambda value: names.get(round(value), value)
    converter = side.get_converter() if hasattr(side, 'get_converter') else side.converter
    if converter is not None and 'Date' in type(converter).__name__:
        import matplotlib.dates as mdates
        if value_mode == 'native':
            return lambda value: (mdates.num2date(value).date() if float(value).is_integer()
                                  else mdates.num2date(value))
        return lambda value: (mdates.num2date(value).date().isoformat() if float(value).is_integer()
                              else mdates.num2date(value).isoformat(timespec='minutes'))
    formatter = side.get_major_formatter()
    if type(formatter).__name__ == 'TimeSeries_DateFormatter':
        import pandas as pd
        return lambda value: _matplotlib_stamp_word(
            pd.Period(ordinal=round(value), freq=formatter.freq).to_timestamp(), value_mode)
    if type(side.get_major_locator()).__name__ == 'FixedLocator':
        words = {round(float(at), 6): label.get_text()
                 for at, label in zip(side.get_majorticklocs(), side.get_ticklabels())}
        if any(word and not _matplotlib_is_number_word(word) for word in words.values()):
            return lambda value: words.get(round(float(value), 6)) or round(float(value), 6)
    return lambda value: round(float(value), 6)


def _matplotlib_is_number_word(word):
    try:
        float(word.replace('\u2212', '-'))
    except ValueError:
        return False
    return True


def _matplotlib_stamp_word(stamp, value_mode='display'):
    if value_mode == 'native':
        return stamp.date() if stamp == stamp.normalize() else stamp.to_pydatetime()
    if stamp == stamp.normalize():
        return stamp.date().isoformat()
    return stamp.isoformat(timespec='minutes')


class _SvgPaintRewriter(_HTMLParser):
    """Theme start-tag presentation while retaining the SVG's original text and structure."""

    def __init__(self, markup):
        """@sideEffect Keep source offsets for selective attribute replacements."""
        super().__init__(convert_charrefs=False)
        self._source = markup
        self._parts = []
        self._copied = 0
        self._line = 1
        self._line_start = 0

    def handle_starttag(self, _tag, _attrs):
        """@sideEffect Collect replacement tags without rewriting intervening SVG."""
        raw = self.get_starttag_text()
        if '#' not in raw and _chart_config['fontFamily'] not in raw:
            return
        themed = _SVG_ATTRIBUTES.sub(_theme_svg_attribute, raw)
        if themed == raw:
            return
        line, column = self.getpos()
        while self._line < line:
            self._line_start = self._source.index('\n', self._line_start) + 1
            self._line += 1
        start = self._line_start + column
        self._parts.append(self._source[self._copied:start])
        self._parts.append(themed)
        self._copied = start + len(raw)

    def rewrite(self):
        """@sideEffect Stream the source through the attribute rewriter."""
        self.feed(self._source)
        self.close()
        if not self._parts:
            return self._source
        self._parts.append(self._source[self._copied:])
        return ''.join(self._parts)


def _theme_svg_attribute(match):
    name = match.group('name')
    if name not in _SVG_PAINT_NAMES and name not in _SVG_FONT_NAMES and name != 'style':
        return match.group(0)
    value = html.unescape(match.group('value'))
    if name == 'style':
        themed = _theme_svg_style(value)
    elif name in _SVG_FONT_NAMES:
        themed = _theme_svg_font(value)
    elif value.strip() == '#000000':
        themed = 'currentColor'
    else:
        return match.group(0)
    if themed == value:
        return match.group(0)
    quote = match.group('quote')
    escaped = html.escape(themed, quote=False).replace(quote, '&quot;' if quote == '"' else '&apos;')
    return f"{match.group('prefix')}{quote}{escaped}{quote}"


def _theme_svg_style(style):
    parts = []
    start = 0
    depth = 0
    for token in _CSS_TOKENS.finditer(style):
        value = token.group(0)
        if value == '(':
            depth += 1
        elif value == ')':
            depth = max(0, depth - 1)
        elif value == ';' and depth == 0:
            parts.append(_theme_svg_declaration(style[start:token.start()]))
            parts.append(';')
            start = token.end()
    parts.append(_theme_svg_declaration(style[start:]))
    return ''.join(parts)


def _theme_svg_declaration(declaration):
    property_name, separator, value = declaration.partition(':')
    name = property_name.strip().lower()
    if not separator:
        return declaration
    if name in _SVG_FONT_NAMES:
        themed = _theme_svg_font(value)
        return declaration if themed == value else f'{property_name}:{themed}'
    if name not in _SVG_PAINT_NAMES:
        return declaration
    paint = value.strip()
    if paint == '#000000':
        return f'{property_name}: currentColor'
    if name == 'fill' and paint == _LEGEND_FACE:
        return f'{property_name}: var(--paper)'
    if name == 'stroke' and paint == _LEGEND_EDGE:
        return _LEGEND_EDGE_INKED
    return declaration


def _theme_svg_font(value):
    """Match family tokens while keeping font-looking contents of other strings and comments inert."""
    source = "'" + _chart_config['fontFamily'] + "', 'DejaVu Sans', sans-serif"
    if source not in value:
        return value
    parts = []
    copied = 0
    for token in _CSS_TOKENS.finditer(value):
        start = token.start()
        if start < copied or not value.startswith(source, start):
            continue
        end = start + len(source)
        if end < len(value) and not (value[end].isspace() or value[end] in ',!'):
            continue
        parts.append(value[copied:start])
        parts.append(_chart_config['fontStack'])
        copied = end
    if not parts:
        return value
    parts.append(value[copied:])
    return ''.join(parts)


def _draw_matplotlib(figure, alt, kept, *, range_state=None, pick=None):
    """@sideEffect Resolve the figure's current layout through Matplotlib's SVG renderer."""
    geometry = {}
    canvas = figure.canvas
    # The final draw still has `savefig`'s crop translation and SVG DPI.
    def capture_geometry(_event):
        if kept is not None:
            geometry['zoom'] = _zoom_map(kept)
        try:
            geometry['rows'], geometry['marks'] = _matplotlib_projection(
                figure, include_marks=True, clipped=pick != 'point',
                value_mode='native' if pick == 'point' else 'display')
        except Exception as error:
            geometry['rows'] = error
            geometry['marks'] = {
                'marksError': "This chart's details can't be shown: its plotted values couldn't be read."
            }
        if range_state is not None:
            try:
                geometry['pickMap'], geometry['axes'] = _matplotlib_range_map(
                    figure, range_state['channels'])
            except Exception as error:
                geometry['rangeError'] = error
    # @python-diagnostics: figure serialization started
    cap = _chart_config['svgCap']
    heavy = _heavy_artists(figure)
    is_over_estimate = sum(cost for _, cost in heavy) > cap
    callback = canvas.mpl_connect('draw_event', capture_geometry)
    try:
        buffer = _save_svg(figure, heavy if is_over_estimate else ())
        if heavy and not is_over_estimate and _svg_bytes(buffer.getvalue()) > cap:
            buffer = _save_svg(figure, heavy)
    finally:
        canvas.mpl_disconnect(callback)
    name = alt
    if name is None:
        suptitle = figure.get_suptitle() if hasattr(figure, 'get_suptitle') else ''
        titles = [suptitle] + [axis.get_title() for axis in figure.get_axes()]
        name = '; '.join(dict.fromkeys(title.strip() for title in titles if title and title.strip()))
    naming = ''
    if name:
        naming = 'aria-label="' + html.escape(name, quote=True) + '" '
    elif figure.get_axes():
        axis = figure.get_axes()[0]
        for channel, title in (('x', axis.get_xlabel()), ('y', axis.get_ylabel())):
            if title.strip():
                naming += 'data-axis-' + channel + '="' + html.escape(title.strip(), quote=True) + '" '
    root = '<svg fill="currentColor" style="font-kerning: none" role="graphics-document" aria-roledescription="visualization" ' + naming
    markup = _SvgPaintRewriter(buffer.getvalue()).rewrite().replace('<svg ', root, 1)
    markup = markup[markup.index('<svg'):]
    if _svg_bytes(markup) > cap:
        raise ValueError('The chart SVG exceeds the runtime size cap.')
    display = {'kind': 'svg', 'markup': markup}
    if 'marks' not in geometry:
        raise RuntimeError('Matplotlib did not report the saved plot geometry.')
    display.update(geometry['marks'])
    if range_state is not None:
        if 'rangeError' in geometry:
            raise geometry['rangeError']
        if 'pickMap' not in geometry or 'axes' not in geometry:
            raise RuntimeError('Matplotlib did not report the saved bound-axis geometry.')
        display['pickMap'] = geometry['pickMap']
        range_state['axes'] = geometry['axes']
    if kept is not None:
        if 'zoom' not in geometry:
            raise RuntimeError('Matplotlib did not report the saved plot geometry.')
        display['chartId'] = kept['chart_id']
        display['zoom'] = geometry['zoom']
    # @python-diagnostics: figure serialized
    return display, geometry['rows']


def _save_svg(figure, rasterized):
    """@sideEffect Draw the figure as SVG, with the given artists as embedded rasters for this save only."""
    import matplotlib
    buffer = io.StringIO()
    kept = [(artist, artist.get_rasterized()) for artist, _ in rasterized]
    options = {'format': 'svg', 'transparent': True, 'metadata': {'Date': None}}
    if kept:
        options['dpi'] = _RASTER_DPI
    try:
        for artist, _ in kept:
            artist.set_rasterized(True)
        with matplotlib.rc_context({'svg.fonttype': 'none', 'svg.hashsalt': 'typerion'}):
            figure.savefig(buffer, **options)
    finally:
        for artist, was_rasterized in kept:
            artist.set_rasterized(was_rasterized)
    return buffer


def _svg_bytes(markup):
    """The markup's UTF-16 length, the unit the cap measures, counted only when it could matter."""
    if len(markup) <= _chart_config['svgCap'] // 2:
        return len(markup)
    return sum(2 if ord(char) > 0xffff else 1 for char in markup)


def _heavy_artists(figure):
    """Each vector artist dense enough to draw as a raster, with its estimated SVG bytes."""
    from matplotlib.collections import Collection
    from matplotlib.lines import Line2D
    heavy = []
    for axis in figure.get_axes():
        for artist in axis.get_children():
            if artist.get_rasterized() or not artist.get_visible():
                continue
            if isinstance(artist, Collection):
                paths = artist.get_paths()
                vertices = sum(len(path.vertices) for path in paths)
                marks = max(len(artist.get_offsets()), len(paths))
                cost = marks * _SVG_BYTES_PER_MARK + vertices * _SVG_BYTES_PER_VERTEX
            elif isinstance(artist, Line2D):
                cost = len(artist.get_xydata()) * _SVG_BYTES_PER_VERTEX
            else:
                continue
            if cost >= _HEAVY_ARTIST_BYTES:
                heavy.append((artist, cost))
    return heavy
