import {afterEach, describe, expect, test} from 'vite-plus/test';

import {disposers, readCellResult, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import type {CellResult, Runtime} from '#/runtimeHost.fixture.ts';
import type {ChartRedraw} from '#/schemas/displays.ts';

/*
 * Constants.
 */

const PYODIDE_TEST_TIMEOUT_MS = 90_000;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const PLOT_BOX = {left: 90, top: 72, width: 180, height: 144};

const ZOOM_CELL = {
  name: 'figure',
  language: 'python',
  source: `import builtins
import weakref
from typerion.view import chart
import matplotlib
matplotlib.use('agg')
from matplotlib.figure import Figure

builtins._typerion_chart_runs = getattr(builtins, '_typerion_chart_runs', 0) + 1
figure = Figure(figsize=(5, 4), dpi=144)
axes = figure.add_axes([0.25, 0.25, 0.5, 0.5])
axes.plot([10, 20, 30], [1, 10, 1000])
axes.set_xlim(10, 30)
axes.set_yscale('log')
axes.set_ylim(1, 1000)
axes.set_title(f'Author run {builtins._typerion_chart_runs}')
chart(figure, alt='Retained sample', zoom=True)
if not hasattr(builtins, '_typerion_chart_figures'):
    builtins._typerion_chart_figures = []
builtins._typerion_chart_figures.append(weakref.ref(figure))

def reject_requested_draw(event):
    if tuple(axes.get_xlim()) == (99, 100):
        raise ValueError('Expected authored draw failure')

figure.canvas.mpl_connect('draw_event', reject_requested_draw)`
} as const;

const WAITING_CELL = {
  name: 'waiting',
  language: 'python',
  source: `import asyncio
print('Chart queue blocked', flush=True)
await asyncio.Event().wait()`
} as const;

const INSPECTION_CELL = {
  name: 'inspection',
  language: 'python',
  source: `import builtins
import gc
gc.collect()
released = sum(reference() is None for reference in builtins._typerion_chart_figures)
alive = sum(reference() is not None for reference in builtins._typerion_chart_figures)
__all__ = ['released', 'alive']`
} as const;

const PARKED_REDRAW_BURST = 128;
const REFUSED_EXPORT_COUNT = 1001;
const TIGHT_CANVAS_POINTS = {width: 432, height: 288};
const SAVED_SVG_DECIMALS = 4;
const ORIGINAL_DRAW_FAILURE = 'The authored draw refused these limits';
const ROLLBACK_CALLBACK_FAILURE = 'A limit callback interrupted restoration';
const PRIOR_READER_LIMITS = [2, 12] as const;

const TARGET_CANCEL_BATCH_SIZE = 50;
const TARGET_CANCEL_ROUNDS = 3;

/** A table reply acknowledges prior runtime messages without entering the Python lane. */
const RUNTIME_RECEIPT_QUERY = {
  search: '',
  filters: [],
  sorting: [],
  pageIndex: 0,
  pageSize: 1
} satisfies Parameters<Runtime['host']['queryTable']>[1];

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('Matplotlib figures through the public Python runtime', () => {
  test(
    'chart lives in typerion.view beside table, and the typerion package keeps input',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'layout',
          language: 'python',
          source: `import typerion
import typerion.input as ui
from typerion.view import chart, table
view_names = sorted(typerion.view.__all__)
is_one_view = typerion.view.chart is chart and typerion.view.table is table
is_one_input = typerion.input is ui
__all__ = ['view_names', 'is_one_view', 'is_one_input']`
        }
      ]);

      const finished = readFinished(runtime, 'layout');
      expect(readExport(finished, 'layout', 'view_names')).toBe('["chart", "svg", "table"]');
      expect(readExport(finished, 'layout', 'is_one_view')).toBe('true');
      expect(readExport(finished, 'layout', 'is_one_input')).toBe('true');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'the old spelling fails with a sentence naming the new one',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'imported', language: 'python', source: 'from typerion import chart'},
        {name: 'read', language: 'python', source: 'import typerion\nfigure = typerion.chart'}
      ]);

      for (const cellName of ['imported', 'read']) {
        expect(readError(runtime, cellName)).toContain(
          'chart is in typerion.view. Write: from typerion.view import chart'
        );
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'draw a named SVG without enabling zoom and keep ordinary exports available to another language',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `from typerion.view import chart
import matplotlib
matplotlib.use('agg')
from matplotlib.figure import Figure

values = [2, 3, 5]
figure = Figure(figsize=(5, 4), dpi=100)
axes = figure.add_axes([0.25, 0.25, 0.5, 0.5])
axes.plot([1, 2, 3], values)
axes.set_xlabel('Trial')
axes.set_ylabel('Yield')
chart(figure, alt='Trial yields')
total = sum(values)
unit = 'kg'
__all__ = ['total', 'unit']`
        },
        {
          name: 'consumer',
          viewShell: undefined,
          javascript: `import {total, unit} from 'cell:figure';
export const grams = total * 1000;
export const label = total + ' ' + unit;`
        }
      ]);

      const finished = readFinished(runtime, 'figure');
      const svg = readSvg(finished);
      expect(svg.namespaceURI).toBe(SVG_NAMESPACE);
      expect(svg.getAttribute('aria-label')).toBe('Trial yields');
      expect(svg.viewBox.baseVal.width).toBeCloseTo(360);
      expect(svg.viewBox.baseVal.height).toBeCloseTo(288);
      expect([...svg.querySelectorAll('text')].map(node => node.textContent)).toEqual(
        expect.arrayContaining(['Trial', 'Yield'])
      );
      expect(finished.display).not.toHaveProperty('zoom');
      const consumer = readFinished(runtime, 'consumer');
      expect(readExport(consumer, 'consumer', 'grams')).toBe('10000');
      expect(readExport(consumer, 'consumer', 'label')).toBe('"10 kg"');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'preserve authored paint-looking SVG text and identifiers while black paint follows the theme',
    async () => {
      const runtime = startRuntime();
      const authoredTitle = 'Literal #000000';
      const authoredLabel = 'fill: #000000';
      const authoredFontStack = "'Typerion Sans', 'DejaVu Sans', sans-serif";
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `from typerion.view import chart
from matplotlib.figure import Figure

figure = Figure(figsize=(5, 4))
axes = figure.add_subplot()
line, = axes.plot([1, 2, 3], [2, 1, 3], color='black')
line.set_gid('series-#000000')
axes.set_title(${JSON.stringify(authoredTitle)})
axes.set_xlabel(${JSON.stringify(authoredLabel)})
axes.set_ylabel(${JSON.stringify(authoredFontStack)})
chart(figure, alt='Authored paint-like text')`
        }
      ]);
      const svg = readSvg(readFinished(runtime, 'figure'));
      const text = [...svg.querySelectorAll('text')].map(node => node.textContent);
      expect(text).toEqual(expect.arrayContaining([authoredTitle, authoredLabel, authoredFontStack]));
      const series = svg.querySelector('[id="series-#000000"]');
      if (series === null) {
        throw new Error('The SVG changed the authored series identifier.');
      }
      const line = series.querySelector('path');
      if (line === null) {
        throw new Error('The authored black series has no path.');
      }
      const inlineStroke = line.style.getPropertyValue('stroke');
      const stroke = inlineStroke === '' ? line.getAttribute('stroke') : inlineStroke;
      expect(stroke?.toLowerCase()).toBe('currentcolor');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'describe authored linear and logarithmic limits in SVG points rather than the figure DPI',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `from typerion.view import chart
import matplotlib
matplotlib.use('agg')
from matplotlib.figure import Figure

figure = Figure(figsize=(5, 4), dpi=144)
axes = figure.add_axes([0.25, 0.25, 0.5, 0.5])
axes.plot([10, 20, 30], [1, 10, 1000])
axes.set_xlim(10, 30)
axes.set_yscale('log')
axes.set_ylim(1, 1000)
chart(figure, zoom=True)`
        }
      ]);

      const finished = readFinished(runtime, 'figure');
      expect(finished.display).toMatchObject({
        kind: 'svg',
        zoom: {
          box: PLOT_BOX,
          isZoomed: false,
          x: {kind: 'continuous', domain: [10, 30], range: [90, 270], scale: 'linear'},
          y: {kind: 'continuous', domain: [1, 1000], range: [216, 72], scale: 'log'}
        }
      });
      const svg = readSvg(finished);
      expect(svg.viewBox.baseVal.width).toBeCloseTo(360);
      expect(svg.viewBox.baseVal.height).toBeCloseTo(288);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'carry date limits as epoch milliseconds and leave category axes out of the zoom capability',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `from datetime import date
from typerion.view import chart
import matplotlib
matplotlib.use('agg')
from matplotlib.figure import Figure

figure = Figure(figsize=(5, 4), dpi=100)
axes = figure.add_axes([0.25, 0.25, 0.5, 0.5])
axes.plot([date(2024, 1, 1), date(2024, 1, 3)], ['early', 'late'])
axes.set_xlim(date(2024, 1, 1), date(2024, 1, 3))
chart(figure, zoom=True)`
        }
      ]);

      const finished = readFinished(runtime, 'figure');
      expect(finished.display).toMatchObject({
        kind: 'svg',
        zoom: {
          box: PLOT_BOX,
          isZoomed: false,
          x: {
            kind: 'continuous',
            domain: [Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 3)],
            range: [90, 270],
            scale: 'linear'
          }
        }
      });
      expect(finished.display).not.toHaveProperty('zoom.y');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'redraw the retained figure, accept reversed axes and reset home without evaluating its author',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [ZOOM_CELL]);
      const chartId = readChartId(runtime, 'figure');

      const zoomed = await runtime.host.redrawChart('figure', chartId, {x: [29, 15], y: [100, 10]});
      expect(zoomed).toMatchObject({
        chartId,
        zoom: {
          box: PLOT_BOX,
          isZoomed: true,
          x: {domain: [29, 15], range: [90, 270]},
          y: {domain: [100, 10], range: [216, 72], scale: 'log'}
        }
      });
      if (zoomed === undefined) {
        throw new Error('The current retained figure was not redrawn.');
      }
      expect(parseSvg(zoomed.markup).textContent).toContain('Author run 1');
      const [earlier, later] = await Promise.all([
        runtime.host.redrawChart('figure', chartId, {x: [11, 21]}),
        runtime.host.redrawChart('figure', chartId, {x: [12, 24]})
      ]);
      expect(earlier).toMatchObject({zoom: {x: {domain: [11, 21]}}});
      expect(later).toMatchObject({zoom: {x: {domain: [12, 24]}}});
      await expect(runtime.host.redrawChart('figure', chartId, {y: [-1, 10]})).rejects.toBeInstanceOf(Error);
      expect(() => runtime.host.redrawChart('figure', chartId, {x: [Number.NaN, 10]})).toThrow(TypeError);
      expect(() => runtime.host.redrawChart('figure', chartId, {x: [10, 10]})).toThrow(TypeError);

      const reset = await runtime.host.redrawChart('figure', chartId, undefined);
      expect(reset).toMatchObject({
        chartId,
        zoom: {isZoomed: false, x: {domain: [10, 30]}, y: {domain: [1, 1000]}}
      });
      if (reset === undefined) {
        throw new Error('The current retained figure was not reset.');
      }
      expect(parseSvg(reset.markup).textContent).toContain('Author run 1');
      expect(
        runtime.messages.filter(message => message.type === 'cell-finished' && message.name === 'figure')
      ).toHaveLength(1);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'redraw date limits in milliseconds and refuse category limits without losing the retained figure',
    async () => {
      const runtime = startRuntime();
      const home = [Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 3)] as const;
      const reversed = [Date.UTC(2024, 0, 3), Date.UTC(2024, 0, 2)] as const;
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `from datetime import date
from typerion.view import chart
from matplotlib.figure import Figure
figure = Figure(figsize=(5, 4))
axes = figure.add_axes([0.25, 0.25, 0.5, 0.5])
axes.plot([date(2024, 1, 1), date(2024, 1, 3)], ['early', 'late'])
axes.set_xlim(date(2024, 1, 1), date(2024, 1, 3))
chart(figure, zoom=True)`
        }
      ]);
      const chartId = readChartId(runtime, 'figure');
      const redraw = await runtime.host.redrawChart('figure', chartId, {x: reversed});
      expect(redraw).toMatchObject({zoom: {isZoomed: true, x: {domain: reversed}}});
      expect(redraw).not.toHaveProperty('zoom.y');
      await expect(runtime.host.redrawChart('figure', chartId, {x: home, y: [0, 1]})).rejects.toBeInstanceOf(
        Error
      );
      const reset = await runtime.host.redrawChart('figure', chartId, {x: undefined});
      expect(reset).toMatchObject({zoom: {isZoomed: false, x: {domain: home}}});
      expect(reset).not.toHaveProperty('zoom.y');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'honor a non-default Matplotlib epoch in reported and actual redraw/reset date windows',
    async () => {
      const runtime = startRuntime();
      const initialDomain = [Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 3)] as const;
      const requestedDomain = [Date.UTC(2024, 0, 1, 6), Date.UTC(2024, 0, 2, 18)] as const;
      const initialLabel = '2024-01-01T00:00 / 2024-01-03T00:00';
      const requestedLabel = '2024-01-01T06:00 / 2024-01-02T18:00';
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `import matplotlib.dates as dates
dates.set_epoch('2000-01-01T00:00:00')
from datetime import date, timezone
from typerion.view import chart
from matplotlib.figure import Figure

figure = Figure(figsize=(5, 4))
axes = figure.add_axes([0.25, 0.25, 0.5, 0.5])
axes.plot([date(2024, 1, 1), date(2024, 1, 3)], [1, 3])

def label_window(changed_axes):
    current = dates.num2date(changed_axes.get_xlim(), tz=timezone.utc)
    changed_axes.set_title(' / '.join(value.strftime('%Y-%m-%dT%H:%M') for value in current))

axes.callbacks.connect('xlim_changed', label_window)
axes.set_xlim(date(2024, 1, 1), date(2024, 1, 3))
chart(figure, alt='Custom-epoch dates', zoom=True)`
        }
      ]);
      const initial = readFinished(runtime, 'figure');
      expect(initial.display).toMatchObject({
        kind: 'svg',
        zoom: {isZoomed: false, x: {domain: initialDomain}}
      });
      expect(readSvg(initial).textContent).toContain(initialLabel);
      const chartId = readChartId(runtime, 'figure');

      const redraw = await runtime.host.redrawChart('figure', chartId, {x: requestedDomain});
      if (redraw === undefined) {
        throw new Error('The current custom-epoch figure was not redrawn.');
      }
      expect(redraw).toMatchObject({
        chartId,
        zoom: {isZoomed: true, x: {domain: requestedDomain}}
      });
      // The title uses `dates.num2date`, so opposite wire conversion errors cannot cancel out.
      expect(parseSvg(redraw.markup).textContent).toContain(requestedLabel);

      const reset = await runtime.host.redrawChart('figure', chartId, undefined);
      if (reset === undefined) {
        throw new Error('The current custom-epoch figure was not reset.');
      }
      expect(reset).toMatchObject({
        chartId,
        zoom: {isZoomed: false, x: {domain: initialDomain}}
      });
      expect(parseSvg(reset.markup).textContent).toContain(initialLabel);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'keep actual opaque Python figures and ordinary shared objects available to another Python cell',
    async () => {
      const runtime = startRuntime();
      const alt = '<Trial "A" & yields>';
      await runAndWait(runtime, [
        {
          name: 'objects',
          language: 'python',
          source: `from typerion.view import chart
from matplotlib.figure import Figure
state = [2, 3]
figure = Figure()
figure.add_subplot().plot(state)
figure.payload = state
chart(figure, alt=${JSON.stringify(alt)})
__all__ = ['figure', 'state']`
        },
        {
          name: 'consumer',
          language: 'python',
          source: `from cell.objects import figure, state
state.append(7)
verdict = 'same object' if state is figure.payload else 'copied'
total = sum(figure.payload)
__all__ = ['verdict', 'total']`
        }
      ]);
      expect(readSvg(readFinished(runtime, 'objects')).getAttribute('aria-label')).toBe(alt);
      const consumer = readFinished(runtime, 'consumer');
      expect(readExport(consumer, 'consumer', 'verdict')).toBe('"same object"');
      expect(readExport(consumer, 'consumer', 'total')).toBe('12');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'replace same-name ownership and release figures after rename, drop and author failure',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [ZOOM_CELL]);
      const firstId = readChartId(runtime, 'figure');
      await runtime.host.redrawChart('figure', firstId, {x: [12, 24]});
      await expect(runtime.host.redrawChart('figure', firstId, {x: [99, 100]})).rejects.toBeInstanceOf(Error);
      await runAndWait(runtime, [ZOOM_CELL]);
      const replacementId = readChartId(runtime, 'figure');
      expect(replacementId).not.toBe(firstId);
      expect(readFinished(runtime, 'figure').display).toMatchObject({
        zoom: {isZoomed: true, x: {domain: [12, 24]}}
      });
      expect(await runtime.host.redrawChart('figure', firstId, {x: [0, 1]})).toBeUndefined();
      expect(await runtime.host.redrawChart('figure', replacementId, undefined)).toMatchObject({
        chartId: replacementId,
        zoom: {isZoomed: false, x: {domain: [10, 30]}}
      });

      await runAndWait(runtime, [{...ZOOM_CELL, name: 'renamed'}, INSPECTION_CELL]);
      const renamedId = readChartId(runtime, 'renamed');
      expect(await runtime.host.redrawChart('figure', replacementId, {x: [0, 1]})).toBeUndefined();
      expect(readExport(readFinished(runtime, 'inspection'), 'inspection', 'released')).toBe('2');
      expect(readExport(readFinished(runtime, 'inspection'), 'inspection', 'alive')).toBe('1');

      runtime.host.dropCells(['renamed']);
      expect(await runtime.host.redrawChart('renamed', renamedId, undefined)).toBeUndefined();
      await runAndWait(runtime, [INSPECTION_CELL]);
      expect(readExport(readFinished(runtime, 'inspection'), 'inspection', 'released')).toBe('3');
      expect(readExport(readFinished(runtime, 'inspection'), 'inspection', 'alive')).toBe('0');

      await runAndWait(runtime, [
        {
          ...ZOOM_CELL,
          name: 'failed',
          source: ZOOM_CELL.source + '\nraise ValueError("Expected author failure")'
        },
        INSPECTION_CELL
      ]);
      expect(runtime.messages.findLast(message => readCellResult(message)?.name === 'failed')?.type).toBe(
        'cell-failed'
      );
      expect(readExport(readFinished(runtime, 'inspection'), 'inspection', 'released')).toBe('4');
      expect(readExport(readFinished(runtime, 'inspection'), 'inspection', 'alive')).toBe('0');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'settle queued redraw on Python stop and refuse the old figure after a real worker restart',
    async () => {
      const runtime = startRuntime();
      const runId = runtime.host.run([ZOOM_CELL, WAITING_CELL]);
      await runtime.waitFor(
        message => message.type === 'cell-finished' && message.name === 'figure' && message.runId === runId
      );
      await waitForChartQueue(runtime);
      const oldId = readChartId(runtime, 'figure');
      const pending = runtime.host.redrawChart('figure', oldId, {x: [12, 24]});
      runtime.host.stopCell('waiting');
      expect(await pending).toBeUndefined();
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      await runAndWait(runtime, [ZOOM_CELL]);
      const nextId = readChartId(runtime, 'figure');
      expect(nextId).not.toBe(oldId);
      expect(await runtime.host.redrawChart('figure', oldId, undefined)).toBeUndefined();
      expect(await runtime.host.redrawChart('figure', nextId, {x: [15, 25]})).toMatchObject({
        chartId: nextId,
        zoom: {isZoomed: true, x: {domain: [15, 25]}}
      });
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'settle pending redraw when the host disposes its real Python frame',
    async () => {
      const runtime = startRuntime();
      const runId = runtime.host.run([ZOOM_CELL, WAITING_CELL]);
      await runtime.waitFor(
        message => message.type === 'cell-finished' && message.name === 'figure' && message.runId === runId
      );
      await waitForChartQueue(runtime);
      const chartId = readChartId(runtime, 'figure');
      const pending = runtime.host.redrawChart('figure', chartId, {x: [12, 24]});
      runtime.host.dispose();
      runtime.frame.remove();
      expect(await pending).toBeUndefined();
      expect(await runtime.host.redrawChart('figure', chartId, undefined)).toBeUndefined();
      expect(runtime.frame.isConnected).toBe(false);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'show a nonzoom 3D figure and refuse 3D zoom, fully categorical zoom and a second figure claim',
    async () => {
      const runtime = startRuntime();
      const source = `from typerion.view import chart
from matplotlib.figure import Figure
from mpl_toolkits.mplot3d import Axes3D
figure = Figure()
figure.add_subplot(projection='3d').plot([0, 1], [1, 2], [2, 3])`;
      await runAndWait(runtime, [
        {
          name: 'three',
          language: 'python',
          source: source + '\nchart(figure, alt="Three dimensions")'
        }
      ]);
      expect(readSvg(readFinished(runtime, 'three')).getAttribute('aria-label')).toBe('Three dimensions');
      expect(readFinished(runtime, 'three').display).not.toHaveProperty('zoom');
      for (const refused of [
        {source: source + '\nchart(figure, zoom=True)', error: /\bValueError:/},
        {
          source: `from typerion.view import chart
from matplotlib.figure import Figure
figure = Figure()
figure.add_subplot().plot(['early', 'late'], ['low', 'high'])
chart(figure, zoom=True)`,
          error: /\bValueError:/
        },
        {source: source + '\nchart(figure)\nchart(figure)', error: /\bRuntimeError:/}
      ]) {
        await runAndWait(runtime, [{name: 'refused', language: 'python', source: refused.source}]);
        const result = runtime.messages.findLast(message => readCellResult(message)?.name === 'refused');
        if (result?.type !== 'cell-failed') {
          throw new Error('The unsupported figure operation did not fail.');
        }
        expect(result.error).toMatch(refused.error);
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'refuse excess retained redraws before parked Python work accumulates',
    async () => {
      const runtime = startRuntime();
      const runId = runtime.host.run([ZOOM_CELL, WAITING_CELL]);
      const initial = await runtime.waitFor(
        message => readCellResult(message)?.name === 'figure' && 'runId' in message && message.runId === runId
      );
      if (initial.type !== 'cell-finished') {
        throw new Error(`The chart prerequisite failed before queue admission: ${JSON.stringify(initial)}`);
      }
      const chartId = readChartId(runtime, 'figure');
      await waitForChartQueue(runtime);
      const requests: Promise<ChartRedraw | undefined>[] = [];
      for (let index = 0; index < PARKED_REDRAW_BURST; index += 1) {
        try {
          requests.push(runtime.host.redrawChart('figure', chartId, {x: [12, 24]}));
        } catch (error) {
          requests.push(Promise.reject(error));
        }
      }
      const settled = Promise.allSettled(requests);
      runtime.host.stopCell('waiting');
      const outcomes = await settled;
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const overload = outcomes.find(outcome => outcome.status === 'rejected');
      if (overload?.status !== 'rejected' || !(overload.reason instanceof Error)) {
        throw new Error('The host admitted the whole bounded redraw burst while Python was parked.');
      }
      expect(overload.reason.message).toMatch(/pending|busy|wait|limit|capacity|too many/i);
      for (const outcome of outcomes) {
        if (outcome.status === 'fulfilled') {
          expect(outcome.value).toBeUndefined();
        }
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'refuse further redraws after repeated target cancellation while Python stays parked',
    async () => {
      const runtime = startRuntime();
      const runId = runtime.host.run([ZOOM_CELL, WAITING_CELL]);
      const initial = await runtime.waitFor(
        message => readCellResult(message)?.name === 'figure' && 'runId' in message && message.runId === runId
      );
      if (initial.type !== 'cell-finished') {
        throw new Error(
          `The chart prerequisite failed before target cancellation: ${JSON.stringify(initial)}`
        );
      }
      const chartId = readChartId(runtime, 'figure');
      await waitForChartQueue(runtime);
      let refusalBeforeDrain: unknown = undefined;
      let settledProbe: Promise<void> | undefined;
      try {
        for (let round = 0; round < TARGET_CANCEL_ROUNDS; round += 1) {
          const requests: Promise<ChartRedraw | undefined>[] = [];
          for (let index = 0; index < TARGET_CANCEL_BATCH_SIZE; index += 1) {
            requests.push(runtime.host.redrawChart('figure', chartId, {x: [12, 24]}));
          }
          const settled = Promise.all(requests);
          runtime.host.stopCell('figure');
          for (const cancelled of await settled) {
            expect(cancelled).toBeUndefined();
          }
          await runtime.host.queryTable('figure', RUNTIME_RECEIPT_QUERY);
        }
        const probe: {error: unknown} = {error: undefined};
        settledProbe = runtime.host.redrawChart('figure', chartId, {x: [15, 25]}).then(
          () => undefined,
          (error: unknown) => {
            probe.error = error;
          }
        );
        await runtime.host.queryTable('figure', RUNTIME_RECEIPT_QUERY);
        refusalBeforeDrain = probe.error;
        expect(
          runtime.messages.some(message => message.type === 'run-finished' && message.runId === runId)
        ).toBe(false);
      } finally {
        runtime.host.stopCell('waiting');
        await settledProbe;
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      }
      if (!(refusalBeforeDrain instanceof Error)) {
        throw new Error(
          'Target cancellation reopened redraw admission while the other Python body still held the queue.'
        );
      }
      expect(refusalBeforeDrain.message).toMatch(/pending|busy|wait|limit|capacity|too many/i);
      await runAndWait(runtime, [ZOOM_CELL]);
      expect(
        await runtime.host.redrawChart('figure', readChartId(runtime, 'figure'), {x: [15, 25]})
      ).toMatchObject({zoom: {isZoomed: true, x: {domain: [15, 25]}}});
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'retire chart figures whose numeric exports were refused before display acceptance',
    async () => {
      const runtime = startRuntime();
      const refused = {
        ...ZOOM_CELL,
        name: 'refused',
        source:
          ZOOM_CELL.source +
          `
for index in range(${REFUSED_EXPORT_COUNT}):
    globals()[f'export_{index}'] = index
__all__ = [f'export_{index}' for index in range(${REFUSED_EXPORT_COUNT})]`
      };
      const observations: {readonly cleanup: string; readonly alive: string | undefined}[] = [];
      for (const cleanup of ['implicit removal', 'language replacement'] as const) {
        await runAndWait(runtime, [refused]);
        const result = runtime.messages.findLast(message => readCellResult(message)?.name === 'refused');
        if (result?.type !== 'cell-failed') {
          throw new Error(
            `The deliberately oversized numeric exports were not refused: ${JSON.stringify(result)}`
          );
        }
        if (cleanup === 'implicit removal') {
          await runAndWait(runtime, [INSPECTION_CELL]);
        } else {
          await runAndWait(runtime, [
            {
              name: 'refused',
              viewShell: undefined,
              javascript: `export const replacement = 'ready';`
            },
            {
              ...INSPECTION_CELL,
              source: 'from cell.refused import replacement\n' + INSPECTION_CELL.source
            }
          ]);
          expect(readExport(readFinished(runtime, 'refused'), 'refused', 'replacement')).toBe('"ready"');
        }
        observations.push({
          cleanup,
          alive: readExport(readFinished(runtime, 'inspection'), 'inspection', 'alive')
        });
      }
      expect(observations).toEqual([
        {cleanup: 'implicit removal', alive: '0'},
        {cleanup: 'language replacement', alive: '0'}
      ]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'discard only incompatible inherited limits when a linear plot becomes logarithmic',
    async () => {
      const runtime = startRuntime();
      const source = `from typerion.view import chart
from matplotlib.figure import Figure
figure = Figure(figsize=(5, 4))
axes = figure.add_axes([0.25, 0.25, 0.5, 0.5])
axes.plot([1, 10, 100], [2, 4, 8])
axes.set_ylim(0, 20)`;
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: source + '\naxes.set_xlim(-10, 10)\nchart(figure, zoom=True)'
        }
      ]);
      await runtime.host.redrawChart('figure', readChartId(runtime, 'figure'), {
        x: [-5, 5],
        y: [4, 12]
      });
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: source + '\naxes.set_xscale("log")\naxes.set_xlim(1, 100)\nchart(figure, zoom=True)'
        }
      ]);
      expect(readFinished(runtime, 'figure').display).toMatchObject({
        zoom: {
          isZoomed: true,
          x: {scale: 'log', domain: [1, 100]},
          y: {scale: 'linear', domain: [4, 12]}
        }
      });
      await expect(
        runtime.host.redrawChart('figure', readChartId(runtime, 'figure'), {x: [-5, 5]})
      ).rejects.toBeInstanceOf(Error);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'describe the actual saved cropped SVG coordinates on initial draw and redraw',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `import matplotlib
from typerion.view import chart
from matplotlib.figure import Figure
matplotlib.rcParams['savefig.bbox'] = 'tight'
matplotlib.rcParams['savefig.pad_inches'] = 0.1
figure = Figure(figsize=(6, 4), dpi=144)
axes = figure.add_axes([0.25, 0.25, 0.5, 0.5])
axes.plot([10, 20, 30], [1, 5, 9])
axes.set_xlim(10, 30)
axes.set_ylim(1, 9)
axes.set_xlabel('Across')
axes.set_ylabel('Along')
chart(figure, zoom=True)`
        }
      ]);
      const display = readFinished(runtime, 'figure').display;
      if (display?.kind !== 'svg' || display.zoom === undefined) {
        throw new Error('The cropped Matplotlib figure did not publish its zoom geometry.');
      }
      expectSavedPlotCoordinates(display.markup, display.zoom);
      const redraw = await runtime.host.redrawChart('figure', readChartId(runtime, 'figure'), {
        x: [12, 24],
        y: [2, 8]
      });
      if (redraw === undefined) {
        throw new Error('The cropped retained figure was not redrawn.');
      }
      expectSavedPlotCoordinates(redraw.markup, redraw.zoom);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'restore shared axes and prior reader limits without masking the original draw failure',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `import builtins
from typerion.view import chart
from matplotlib.figure import Figure
figure = Figure(figsize=(5, 4))
axes = figure.add_axes([0.1, 0.55, 0.8, 0.35])
sibling = figure.add_axes([0.1, 0.1, 0.8, 0.35], sharex=axes, sharey=axes)
for plot in (axes, sibling):
    plot.plot([0, 5, 10], [0, 5, 10])
axes.set_xlim(0, 10)
axes.set_ylim(0, 10)
chart(figure, zoom=True)

def refuse_inconsistent_limits(changed):
    if changed.get_ylim()[0] > changed.get_xlim()[0]:
        raise RuntimeError(${JSON.stringify(ROLLBACK_CALLBACK_FAILURE)})

def refuse_requested_draw(event):
    if axes.get_xlim()[0] >= 20:
        raise ValueError(${JSON.stringify(ORIGINAL_DRAW_FAILURE)})

limit_callback = axes.callbacks.connect('xlim_changed', refuse_inconsistent_limits)
draw_callback = figure.canvas.mpl_connect('draw_event', refuse_requested_draw)
builtins._typerion_rollback_observation = (figure, axes, sibling, limit_callback, draw_callback)`
        }
      ]);
      const chartId = readChartId(runtime, 'figure');
      await runtime.host.redrawChart('figure', chartId, {x: PRIOR_READER_LIMITS, y: PRIOR_READER_LIMITS});
      const refused = await runtime.host
        .redrawChart('figure', chartId, {
          x: [20, 30],
          y: [20, 30]
        })
        .then(
          () => undefined,
          (error: unknown) => error
        );
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `import builtins
from typerion.view import chart
figure, axes, sibling, limit_callback, draw_callback = builtins._typerion_rollback_observation
captured = [tuple(bounds) for plot in (axes, sibling) for bounds in (plot.get_xlim(), plot.get_ylim())]
prior = tuple(${JSON.stringify(PRIOR_READER_LIMITS)})
observed = 'restored' if all(bounds == prior for bounds in captured) else repr(captured)
axes.callbacks.disconnect(limit_callback)
figure.canvas.mpl_disconnect(draw_callback)
chart(figure, zoom=True)
__all__ = ['observed']`
        }
      ]);
      if (!(refused instanceof Error)) {
        throw new Error('The actual Matplotlib draw callback did not refuse the redraw.');
      }
      expect(refused.message).toContain(ORIGINAL_DRAW_FAILURE);
      expect(refused.message).not.toContain(ROLLBACK_CALLBACK_FAILURE);
      expect(readExport(readFinished(runtime, 'figure'), 'figure', 'observed')).toBe('"restored"');
      expect(readFinished(runtime, 'figure').display).toMatchObject({
        zoom: {
          isZoomed: true,
          x: {domain: PRIOR_READER_LIMITS},
          y: {domain: PRIOR_READER_LIMITS}
        }
      });
    },
    PYODIDE_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

function readFinished(runtime: Runtime, cellName: string) {
  const result = runtime.messages.findLast(message => readCellResult(message)?.name === cellName);
  if (result?.type !== 'cell-finished') {
    throw new Error(`The cell did not finish: ${JSON.stringify(result)}`);
  }
  return result;
}

function readError(runtime: Runtime, cellName: string): string {
  const result = runtime.messages.findLast(message => readCellResult(message)?.name === cellName);
  if (result?.type !== 'cell-failed') {
    throw new Error(`The cell did not fail: ${JSON.stringify(result)}`);
  }
  return result.error;
}

function readSvg(result: CellResult): SVGSVGElement {
  if (result.type !== 'cell-finished' || result.display?.kind !== 'svg') {
    throw new Error(`The cell did not produce an SVG: ${JSON.stringify(result)}`);
  }
  return parseSvg(result.display.markup);
}

function readChartId(runtime: Runtime, cellName: string): number {
  const display = readFinished(runtime, cellName).display;
  if (display?.kind !== 'svg' || display.chartId === undefined) {
    throw new Error(`The cell did not retain a zoomable figure: ${cellName}`);
  }
  return display.chartId;
}

function waitForChartQueue(runtime: Runtime): Promise<unknown> {
  return runtime.waitFor(
    message =>
      message.type === 'cell-log' &&
      message.name === 'waiting' &&
      message.entries.some(entry => entry.text === 'Chart queue blocked')
  );
}

function parseSvg(markup: string): SVGSVGElement {
  const document = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = document.querySelector('svg');
  if (document.querySelector('parsererror') !== null || svg === null) {
    throw new Error('The figure did not contain a readable SVG document.');
  }
  return svg;
}

function expectSavedPlotCoordinates(markup: string, zoom: ChartRedraw['zoom']): void {
  const svg = parseSvg(markup);
  const clip = svg.querySelector('clipPath rect');
  if (clip === null || zoom.x === undefined || zoom.y === undefined) {
    throw new Error('The real saved SVG did not contain the two-axis plot clip required by this fixture.');
  }
  const left = readSvgNumber(clip, 'x');
  const top = readSvgNumber(clip, 'y');
  const width = readSvgNumber(clip, 'width');
  const height = readSvgNumber(clip, 'height');
  expect(svg.viewBox.baseVal.width).toBeLessThan(TIGHT_CANVAS_POINTS.width);
  expect(svg.viewBox.baseVal.height).toBeLessThan(TIGHT_CANVAS_POINTS.height);
  expect(zoom.box.left).toBeCloseTo(left, SAVED_SVG_DECIMALS);
  expect(zoom.box.top).toBeCloseTo(top, SAVED_SVG_DECIMALS);
  expect(zoom.box.width).toBeCloseTo(width, SAVED_SVG_DECIMALS);
  expect(zoom.box.height).toBeCloseTo(height, SAVED_SVG_DECIMALS);
  expect(zoom.x.range[0]).toBeCloseTo(left, SAVED_SVG_DECIMALS);
  expect(zoom.x.range[1]).toBeCloseTo(left + width, SAVED_SVG_DECIMALS);
  expect(zoom.y.range[0]).toBeCloseTo(top + height, SAVED_SVG_DECIMALS);
  expect(zoom.y.range[1]).toBeCloseTo(top, SAVED_SVG_DECIMALS);
}

function readSvgNumber(element: Element, attribute: string): number {
  const raw = element.getAttribute(attribute);
  if (raw === null) {
    throw new Error(`The saved plot has no ${attribute} coordinate.`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`The saved plot has an invalid ${attribute} coordinate.`);
  }
  return value;
}
