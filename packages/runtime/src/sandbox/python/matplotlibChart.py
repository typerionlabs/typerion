"""Matplotlib figures owned by the cell incarnation and body that drew them."""

import contextvars
import datetime as _datetime
import html
import importlib.util
import io
import math
import re
import sys
import types
from html.parser import HTMLParser as _HTMLParser
from pathlib import Path

_DAY_MS = 86400000
_UNIX_EPOCH = _datetime.datetime(1970, 1, 1, tzinfo=_datetime.timezone.utc)
_POINTS_PER_INCH = 72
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

_chart_owner = contextvars.ContextVar('typerion_chart_owner', default=None)
_chart_figures = {}
_chart_config = None
_chart_fonts_ready = False


def configure_chart_runtime(config):
    """@sideEffect Fix the chart font and palette inputs for this interpreter."""
    global _chart_config
    _chart_config = config


async def prepare_matplotlib():
    """@sideEffect Register the actual chart fonts before authored Matplotlib runs."""
    global _chart_fonts_ready
    if _chart_fonts_ready or importlib.util.find_spec('matplotlib') is None:
        return
    if _chart_config is None:
        raise RuntimeError('The runtime did not configure its chart fonts.')
    from pyodide.http import pyfetch
    from fontTools.ttLib import TTFont
    import matplotlib
    from matplotlib import cycler, font_manager

    for face in _chart_config['fonts']:
        response = await pyfetch(face['url'])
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
        'display': None,
        'face_kind': None,
        'limits': previous['limits'] if previous is not None else None,
    }
    return owner, _chart_owner.set(owner)


def finish_chart(owner, token, outcome):
    """@sideEffect End author access and retire a failed body's retained figure."""
    owner['is_active'] = False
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


def chart(figure, *, alt=None, zoom=False):
    """Show a Matplotlib figure, optionally retaining its continuous axes for zoom.

    @sideEffect Draws SVG and records the current body's figure.
    """
    owner = _chart_owner.get()
    if owner is None or not owner['is_active']:
        raise RuntimeError('chart must be called while its cell body is running.')
    if owner['face_kind'] is not None:
        raise RuntimeError(_already_shows(owner['face_kind'], 'chart'))
    figure_module = sys.modules.get('matplotlib.figure')
    if figure_module is None or not isinstance(figure, figure_module.Figure):
        raise TypeError('chart supports a Matplotlib Figure. Altair, Plotly and chart picks are not supported yet.')
    if alt is not None and not isinstance(alt, str):
        raise TypeError("chart's alt must be a string.")
    if not isinstance(zoom, bool):
        raise TypeError("chart's zoom must be True or False.")
    axes = figure.get_axes()
    if zoom and any(axis.name != 'rectilinear' for axis in axes):
        raise ValueError('Only rectilinear 2D Matplotlib axes can zoom. Use chart(figure) for this figure.')
    kept = None
    if zoom:
        if not axes:
            raise ValueError('This Matplotlib figure has no plot to zoom.')
        home = {'x': tuple(axes[0].get_xlim()), 'y': tuple(axes[0].get_ylim())}
        kept = {'figure': figure, 'alt': alt, 'home': home, 'limits': None, 'chart_id': owner['chart_id']}
        available = _zoom_axes(figure)
        if not available:
            raise ValueError('This Matplotlib figure has no continuous axis to zoom. Use chart(figure) instead.')
        inherited = owner['limits']
        if inherited is not None:
            _apply_limits(kept, {
                channel: ends for channel, ends in inherited.items()
                if channel in available and _limits_problem(ends, available[channel]['scale']) is None
            })
    display = _draw_matplotlib(figure, alt, kept)
    if kept is not None:
        _chart_figures[owner['key']] = kept
    owner['display'] = display
    owner['face_kind'] = 'chart'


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
        result = _draw_matplotlib(figure, kept['alt'], kept)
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


def _draw_matplotlib(figure, alt, kept):
    """@sideEffect Resolve the figure's current layout through Matplotlib's SVG renderer."""
    import matplotlib

    buffer = io.StringIO()
    geometry = {} if kept is not None else None
    canvas = figure.canvas
    callback = None
    # The final draw still has `savefig`'s crop translation and SVG DPI.
    if kept is not None:
        def capture_geometry(_event):
            geometry['zoom'] = _zoom_map(kept)
        callback = canvas.mpl_connect('draw_event', capture_geometry)
    try:
        with matplotlib.rc_context({'svg.fonttype': 'none', 'svg.hashsalt': 'typerion'}):
            figure.savefig(buffer, format='svg', transparent=True, metadata={'Date': None})
    finally:
        if callback is not None:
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
    cap = _chart_config['svgCap']
    if len(markup) > cap // 2 and sum(2 if ord(char) > 0xffff else 1 for char in markup) > cap:
        raise ValueError('The chart SVG exceeds the runtime size cap.')
    display = {'kind': 'svg', 'markup': markup}
    if kept is not None:
        if 'zoom' not in geometry:
            raise RuntimeError('Matplotlib did not report the saved plot geometry.')
        display['chartId'] = kept['chart_id']
        display['zoom'] = geometry['zoom']
    return display

