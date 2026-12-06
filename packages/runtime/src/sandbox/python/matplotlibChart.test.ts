import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {afterEach, describe, expect, test} from 'vite-plus/test';
import {server} from 'vitest/browser';

import {disposers, readCellResult, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import type {CellResult, Runtime} from '#/runtimeHost.fixture.ts';
import type {ChartMark, ChartRedraw} from '#/schemas/displays.ts';
import {FIGURE_CAPS, MAX_CHART_MARKS, MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import type {TableQuery} from '#/schemas/tables.ts';
import {CATEGORY_COLORS, SEQUENTIAL_COLORS} from '#/theme.ts';

/*
 * Constants.
 */

/**
 * Matplotlib's native libraries intermittently hang while loading only in Playwright's WebKit on Linux.
 * This never reproduces in macOS WebKit or Chromium. Playwright's WebKit on Linux is not Safari.
 */
const SHOULD_SKIP_LINUX_WEBKIT = server.browser === 'webkit' && server.platform === 'linux';

const PYODIDE_TEST_TIMEOUT_MS = 90_000;
const PYODIDE_PACKAGES_TEST_TIMEOUT_MS = 300_000;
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

const SEABORN_LOCK = `[pypi]
seaborn = { version = "0.13.2", sha256 = "636f8336facf092165e27924f223d3c62ca560b1f2bb5dff7ab7fad265361987" }`;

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

describe.skipIf(SHOULD_SKIP_LINUX_WEBKIT)('Matplotlib figures through the public Python runtime', () => {
  test.each([
    {style: 'pyplot show', ending: 'plt.show()'},
    {style: 'figure show', ending: 'figure.show()'},
    {style: 'last expression', ending: 'figure'},
    {style: 'returned figure', ending: 'def render():\n    return figure\nrender()'},
    {style: 'display', ending: 'display(figure)'},
    {style: 'open pyplot state', ending: 'plt.title("Coffee sales")'},
    {style: 'explicit chart', ending: 'from typerion.view import chart\nchart(figure)'},
    {
      style: 'IPython display with a caption',
      ending: "from IPython.display import display\ndisplay('Coffee caption')\ndisplay(figure)"
    },
    {style: 'IPython display', ending: 'from IPython.display import display\ndisplay(figure)'}
  ])(
    '$style hands a real drawing to the host',
    async ({ending}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'coffee',
          language: 'python',
          source: `import matplotlib.pyplot as plt
figure, axes = plt.subplots()
axes.plot([1, 2], [50, 70])
axes.set_title('Coffee sales')
${ending}`
        }
      ]);
      const result = readFinished(runtime, 'coffee');
      expect(result.display).toMatchObject({kind: 'svg', markup: expect.stringContaining('Coffee sales')});
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test.each([
    {style: 'show', ending: 'figure.show()'},
    {style: 'display', ending: 'figure.display()'},
    {style: 'runtime display', ending: 'display(figure)'},
    {style: 'IPython display', ending: 'from IPython.display import display\ndisplay(figure)'}
  ])(
    'Altair $style retains the supported chart spec and backing rows',
    async ({ending}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'rain',
          language: 'python',
          source: `import altair as alt
rows = [{'day': 'Mon', 'rain': 3}, {'day': 'Tue', 'rain': 1.25}]
figure = alt.Chart(alt.Data(values=rows)).mark_bar().encode(x='day:N', y='rain:Q')
${ending}`
        }
      ]);
      const result = readFinished(runtime, 'rain');
      expect(result.display).toMatchObject({kind: 'vega-lite', data: {rowCount: 2}});
      if (result.display?.kind !== 'vega-lite') {
        throw new Error('Altair did not produce its chart.');
      }
      expect(JSON.parse(result.display.specJson)).toMatchObject({
        mark: {type: 'bar'},
        encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}
      });
      expect(await runtime.host.queryTable('rain', {...RUNTIME_RECEIPT_QUERY, pageSize: 10})).toMatchObject({
        rows: [
          ['Mon', '3'],
          ['Tue', '1.25']
        ]
      });
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test.each([
    {
      style: 'object',
      second:
        "figure, axes = plt.subplots()\naxes.bar(['drip', 'latte'], [100, 140])\naxes.set_title('Coffee revenue by item')\ndisplay(figure)"
    },
    {
      style: 'pyplot',
      second: "plt.bar(['drip', 'latte'], [100, 140])\nplt.title('Coffee revenue by item')\nplt.show()"
    }
  ])(
    'two ordinary figures keep both drawings without leaking pyplot state to the next cell ($style)',
    async ({second}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'coffee',
          language: 'python',
          source: `import matplotlib.pyplot as plt
plt.plot([1, 2], [50, 70])
plt.title('Daily coffee sales')
plt.show()
${second}`
        },
        {
          name: 'next',
          language: 'python',
          source: 'import matplotlib.pyplot as plt\ncount = len(plt.get_fignums())\n__all__ = ["count"]'
        }
      ]);
      const result = readFinished(runtime, 'coffee');
      expect(result.display).toMatchObject({
        kind: 'svg',
        markup: expect.stringContaining('Daily coffee sales')
      });
      expect(result.display).toMatchObject({markup: expect.stringContaining('Coffee revenue by item')});
      expect(readExport(readFinished(runtime, 'next'), 'next', 'count')).toBe('0');
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test.each([
    {
      style: 'pandas scatter matrix',
      source: 'pd.plotting.scatter_matrix(frame, figsize=(12, 8))'
    },
    {
      style: '20,640-point sized and colored scatter',
      source: 'frame.plot(kind="scatter", x="x", y="y", s=frame["z"] * 40, c="z", cmap="jet", alpha=0.4)'
    },
    {style: '200,000-point scatter', source: 'plt.scatter(rng.random(200_000), rng.random(200_000))'},
    {style: '2,000,000-point scatter', source: 'plt.scatter(rng.random(2_000_000), rng.random(2_000_000))'},
    {style: 'hexbin', source: 'plt.hexbin(rng.random(200_000), rng.random(200_000), gridsize=300)'},
    {style: 'dense line', source: 'plt.plot(rng.random(1_000_000))'},
    {
      style: 'seaborn scatter',
      source: 'import seaborn as sns\nsns.scatterplot(x=rng.random(200_000), y=rng.random(200_000))'
    },
    {style: 'seaborn pairplot', source: 'import seaborn as sns\nsns.pairplot(frame)'}
  ])(
    'a $style past the SVG cap draws its dense marks as a raster under vector axes',
    async ({source}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'dense',
          language: 'python',
          packages: source.includes('seaborn') ? await buildPackages('seaborn', SEABORN_LOCK) : undefined,
          source: `import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
rng = np.random.default_rng(7)
frame = pd.DataFrame({'x': rng.random(20_640), 'y': rng.random(20_640), 'z': rng.random(20_640)})
${source}
plt.gcf().suptitle('Longitude')`
        }
      ]);
      const display = readFinished(runtime, 'dense').display;
      if (display?.kind !== 'svg') {
        throw new Error('The dense figure did not draw.');
      }
      expect(display.markup.length).toBeLessThanOrEqual(FIGURE_CAPS.svg.length);
      const svg = new DOMParser().parseFromString(display.markup, 'image/svg+xml');
      expect(svg.querySelector('image')).not.toBeNull();
      expect([...svg.querySelectorAll('text')].map(text => text.textContent)).toContain('Longitude');
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test(
    'a figure that refuses serialization fails its cell rather than reporting a clean run',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'broken',
          language: 'python',
          source: `import matplotlib.pyplot as plt
figure, axes = plt.subplots()
axes.plot([1, 2])
def refuse(*args, **kwargs):
    raise ValueError('This figure cannot be drawn')
figure.savefig = refuse
figure`
        }
      ]);
      expect(runtime.messages.findLast(message => readCellResult(message)?.name === 'broken')).toMatchObject({
        type: 'cell-failed',
        error: expect.stringContaining('This figure cannot be drawn')
      });
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test.each([
    {
      library: 'Altair',
      source: `import altair as alt
from typerion.view import chart
rows = [{'kind': 'A', 'value': 3}, {'kind': 'B', 'value': 7}]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_bar().encode(
    x='kind:N', y='value:Q', color=alt.Color('kind:N', sort=['B', 'A']),
), pick='color')
__all__ = ['picked']`
    },
    {
      library: 'Matplotlib',
      source: `from matplotlib.figure import Figure
from typerion.view import chart
figure = Figure()
axes = figure.subplots()
axes.scatter([1, 2], [3, 4], label='A')
axes.scatter([1, 2], [5, 6], label='B')
handles, labels = axes.get_legend_handles_labels()
axes.legend(handles[::-1], labels[::-1], title='Kind')
picked = chart(figure, pick='color')
__all__ = ['picked']`
    }
  ])(
    '$library color picks preserve legend order and rerun native membership through clear',
    async ({library, source}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'groups',
          language: 'python',
          source
        },
        {
          name: 'reader',
          language: 'python',
          source: `from cell.groups import picked
summary = [picked.categories, picked.contains(['A', 'B']), picked.is_picked]
__all__ = ['summary']`
        }
      ]);
      const initial = '[["B", "A"], [true, true], false]';
      expect(readExport(readFinished(runtime, 'reader'), 'reader', 'summary')).toBe(initial);
      const control = readFinished(runtime, 'groups').controls.find(control => control.kind === 'chartPick');
      if (control?.kind !== 'chartPick') {
        throw new Error(`The ${library} legend has no pick binding.`);
      }
      for (const [pick, expected] of [
        [[{kind: 'categories', categories: ['B']}], '[["B"], [false, true], true]'],
        [[{kind: 'all'}], initial]
      ] as const) {
        const boundary = runtime.messages.length;
        const moved = runtime.waitFor(
          message =>
            runtime.messages.indexOf(message) >= boundary && readCellResult(message)?.name === 'reader'
        );
        runtime.host.setControl('groups', control.id, {bindingId: control.bindingId, pick});
        expect(readExport(await moved, 'reader', 'summary')).toBe(expected);
      }
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test(
    'Altair xy picks resolve aliased axes and combine native predicates',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'scatter',
          language: 'python',
          source: `import altair as alt
from typerion.view import chart
rows = [{'x': n, 'y': n} for n in [1, 5, 9]]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_point().encode(
    x=alt.X('x:Q', scale=alt.Scale(domain=[0, 10])),
    y=alt.Y('y:Q', scale=alt.Scale(domain=[0, 10])),
), pick='xy')
axis = picked.x
__all__ = ['picked', 'axis']`
        },
        {
          name: 'reader',
          language: 'python',
          source: `from cell.scatter import picked, axis
summary = [list(axis.range), list(picked.y.range), picked.contains([1, 5, 9], [1, 5, 9])]
__all__ = ['summary']`
        }
      ]);
      expect(readExport(readFinished(runtime, 'reader'), 'reader', 'summary')).toBe(
        '[[0, 10], [0, 10], [true, true, true]]'
      );
      const control = readFinished(runtime, 'scatter').controls.find(control => control.kind === 'chartPick');
      if (control?.kind !== 'chartPick') {
        throw new Error('The Altair scatter has no pick binding.');
      }
      const boundary = runtime.messages.length;
      const moved = runtime.waitFor(
        message => runtime.messages.indexOf(message) >= boundary && readCellResult(message)?.name === 'reader'
      );
      runtime.host.setControl('scatter', control.id, {
        bindingId: control.bindingId,
        pick: [
          {kind: 'range', range: [0, 6]},
          {kind: 'range', range: [4, 10]}
        ]
      });
      expect(readExport(await moved, 'reader', 'summary')).toBe('[[0, 6], [4, 10], [false, true, false]]');
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test(
    'Altair y picks preserve category order and native membership',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'groups',
          language: 'python',
          source: `import altair as alt
from typerion.view import chart
rows = [{'kind': 'A', 'value': 3}, {'kind': 'B', 'value': 7}]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_bar().encode(
    x='value:Q', y=alt.Y('kind:N', sort=['B', 'A']),
), pick='y')
__all__ = ['picked']`
        },
        {
          name: 'reader',
          language: 'python',
          source: `from cell.groups import picked
summary = [picked.categories, picked.contains(['A', 'B']), picked.is_picked]
__all__ = ['summary']`
        }
      ]);
      expect(readExport(readFinished(runtime, 'reader'), 'reader', 'summary')).toBe(
        '[["B", "A"], [true, true], false]'
      );
      const control = readFinished(runtime, 'groups').controls.find(control => control.kind === 'chartPick');
      if (control?.kind !== 'chartPick') {
        throw new Error('The Altair categories have no pick binding.');
      }
      const boundary = runtime.messages.length;
      const moved = runtime.waitFor(
        message => runtime.messages.indexOf(message) >= boundary && readCellResult(message)?.name === 'reader'
      );
      runtime.host.setControl('groups', control.id, {
        bindingId: control.bindingId,
        pick: [{kind: 'categories', categories: ['B']}]
      });
      expect(readExport(await moved, 'reader', 'summary')).toBe('[["B"], [false, true], true]');
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test(
    'Altair x picks resolve native dates before readers run and retain their predicates',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'days',
          language: 'python',
          source: `import altair as alt
from typerion.view import chart
rows = [{'day': '2025-01-01', 'v': 3}, {'day': '2025-01-02', 'v': 7}, {'day': '2025-01-03', 'v': 5}]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_line().encode(x='day:T', y='v:Q'), pick='x')
__all__ = ['picked']`
        },
        {
          name: 'reader',
          language: 'python',
          source: `from datetime import date
from cell.days import picked
summary = [str(end) for end in picked.range] + [picked.is_picked, picked.contains([date(2025, 1, 1), date(2025, 1, 3)])]
__all__ = ['summary']`
        },
        {
          name: 'missing',
          language: 'python',
          source: `import altair as alt
from typerion.view import chart
chart(alt.Chart(alt.Data(values=[{'v': 3}])).mark_point().encode(y='v:Q'), pick='x')`
        }
      ]);
      expect(readExport(readFinished(runtime, 'reader'), 'reader', 'summary')).toBe(
        '["2025-01-01", "2025-01-03", false, [true, true]]'
      );
      expect(runtime.messages.findLast(message => readCellResult(message)?.name === 'missing')).toMatchObject(
        {
          type: 'cell-failed',
          error: expect.stringContaining('x')
        }
      );
      const control = readFinished(runtime, 'days').controls.find(control => control.kind === 'chartPick');
      if (control?.kind !== 'chartPick') {
        throw new Error('The Altair dates have no pick binding.');
      }
      const expected = '["2025-01-02", "2025-01-03", true, [false, true]]';
      const moved = runtime.waitFor(message => readExport(message, 'reader', 'summary') === expected);
      runtime.host.setControl('days', control.id, {
        bindingId: control.bindingId,
        pick: [{kind: 'range', range: [Date.UTC(2025, 0, 2), Date.UTC(2025, 0, 3)]}]
      });
      await moved;
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test(
    'page cycles theme default Matplotlib lines while authored cycles survive',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        plottedCell('defaults', 'ax.plot([1, 3, 2])\nax.plot([2, 1, 3])'),
        {
          name: 'authored',
          language: 'python',
          source: `import matplotlib.pyplot as plt
from typerion.view import chart
with plt.rc_context({'axes.prop_cycle': plt.cycler(color=['red', 'blue'])}):
    figure, axes = plt.subplots()
    axes.plot([1, 3, 2])
    axes.plot([2, 1, 3])
    chart(figure)`
        }
      ]);
      const defaults = readSvgFigure(runtime, 'defaults').markup;
      expect(defaults).toContain(`stroke: ${CATEGORY_COLORS[0]}`);
      expect(defaults).toContain(`stroke: ${CATEGORY_COLORS[1]}`);
      const authored = readSvgFigure(runtime, 'authored').markup;
      expect(authored).toContain('stroke: #ff0000');
      expect(authored).toContain('stroke: #0000ff');
      expect(authored).not.toContain(CATEGORY_COLORS[0]);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test.each([
    {kind: 'plot', method: 'plot', paint: 'color'},
    {kind: 'bar', method: 'bar', paint: 'color'},
    {kind: 'scatter', method: 'scatter', paint: 'color'},
    {kind: 'scatter-edge', method: 'scatter', paint: "facecolors='none', edgecolors"}
  ])(
    'legend picks retain drawn order through native changes and redraws: $kind',
    async ({kind, method, paint}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: kind,
          language: 'python',
          source: `from matplotlib.figure import Figure
from typerion.view import chart
figure = Figure()
axis = figure.subplots()
axis.${method}([1, 2], [3, 4], label='A', ${paint}='red')
axis.${method}([1, 2], [5, 6], label='B', ${paint}='blue')
handles, labels = axis.get_legend_handles_labels()
axis.legend(handles[::-1], labels[::-1], title='Weather')
picked = chart(figure, pick='color', zoom=True)
summary = [list(picked.categories), picked.contains('A'), picked.contains('B')]
__all__ = ['summary']`
        }
      ]);
      const finished = readFinished(runtime, kind);
      expect(readExport(finished, kind, 'summary')).toBe('[["B", "A"], true, true]');
      const figure = readSvgFigure(runtime, kind);
      expect(figure.pickMap?.legend).toMatchObject({
        categories: ['B', 'A'],
        colors: ['#0000ff', '#ff0000']
      });
      const control = finished.controls.find(control => control.kind === 'chartPick');
      if (control?.kind !== 'chartPick' || figure.chartId === undefined) {
        throw new Error('The legend has no bound pick or retained figure.');
      }
      const moved = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === kind &&
          readExport(message, kind, 'summary') === '[["B"], false, true]'
      );
      runtime.host.setControl(kind, control.id, {
        bindingId: control.bindingId,
        pick: [{kind: 'categories', categories: ['B']}]
      });
      await moved;
      const current = readSvgFigure(runtime, kind);
      if (current.chartId === undefined) {
        throw new Error('The current legend did not retain its figure.');
      }
      const redraw = await runtime.host.redrawChart(kind, current.chartId, {x: [1, 2]});
      expect(redraw?.pickMap?.legend?.categories).toEqual(['B', 'A']);
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test.each([
    {kind: 'bar', plot: "axes.bar(['A', 'B', 'C'], [3, 5, 7])", expected: 'B', value: "'B'"},
    {
      kind: 'date',
      plot: 'axes.plot([date(2025, 1, day) for day in [1, 2, 3]], [3, 5, 7])',
      expected: '2025-01-02',
      value: 'date(2025, 1, 2)'
    },
    {
      kind: 'instant',
      plot: 'axes.plot([datetime(2025, 1, day, 12, 34, 56, 123000, tzinfo=timezone.utc) for day in [1, 2, 3]], [3, 5, 7])',
      expected: '2025-01-02 12:34:56.123000+00:00',
      value: 'datetime(2025, 1, 2, 12, 34, 56, 123000, tzinfo=timezone.utc)'
    },
    {
      kind: 'clipped',
      plot: 'axes.scatter([-10, 1, 20], [3, 5, 7])\naxes.set_xlim(0, 2)',
      expected: '1.0',
      value: '1'
    }
  ])(
    'Matplotlib point picks rerun native readers without losing row identity: $kind',
    async ({kind, plot, expected, value}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'figure',
          language: 'python',
          source: `from datetime import date, datetime, timezone
from matplotlib.figure import Figure
from typerion.view import chart
figure = Figure()
axes = figure.subplots()
${plot}
picked = chart(figure, pick='point', zoom=${kind === 'clipped' ? 'True' : 'False'})
__all__ = ['picked']`
        },
        {
          name: 'reader',
          language: 'python',
          source: `from datetime import date, datetime, timezone
from cell.figure import picked
if picked.is_picked and '${kind}' in ('date', 'instant'):
    assert isinstance(picked.x, date)
    assert isinstance(picked.row['x'], date)
summary = [picked.is_picked, str(picked.x), picked.row['y'] if picked.is_picked else None, picked.contains(${value})]
__all__ = ['summary']`
        }
      ]);
      const figure = readSvgFigure(runtime, 'figure');
      expect(figure.marks).toHaveLength(3);
      for (const [pick, summary] of [
        [[{kind: 'point', point: {series: 0, index: 1}}], `[true, "${expected}", 5, true]`],
        [[{kind: 'all'}], '[false, "None", null, false]']
      ] as const) {
        const control = readFinished(runtime, 'figure').controls.find(
          control => control.kind === 'chartPick'
        );
        if (control?.kind !== 'chartPick') {
          throw new Error('The Matplotlib point chart has no pick binding.');
        }
        const boundary = runtime.messages.length;
        const moved = runtime.waitFor(
          message =>
            runtime.messages.indexOf(message) >= boundary && readCellResult(message)?.name === 'reader'
        );
        runtime.host.setControl('figure', control.id, {bindingId: control.bindingId, pick});
        expect(readExport(await moved, 'reader', 'summary')).toBe(summary);
      }
      if (kind === 'clipped') {
        const current = readSvgFigure(runtime, 'figure');
        if (current.chartId === undefined) {
          throw new Error('The point chart did not retain its zoomable figure.');
        }
        const redrawn = await runtime.host.redrawChart('figure', current.chartId, {x: [0, 1.5]});
        expect(redrawn?.marks).toHaveLength(3);
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'native picks preserve categories, dates and reversed log axes and refuse unsupported picks',
    async () => {
      const runtime = startRuntime();
      const imports = `from matplotlib.figure import Figure
from typerion.view import chart
`;
      await runAndWait(runtime, [
        {
          name: 'categories',
          language: 'python',
          source:
            imports +
            `figure = Figure()
axis = figure.subplots()
axis.bar(['early', 'late'], [1, 2])
picked = chart(figure, pick='x')
categories = picked.categories
__all__ = ['categories']`
        },
        {
          name: 'dates',
          language: 'python',
          source:
            imports +
            `from datetime import date
figure = Figure()
axis = figure.subplots()
axis.plot([date(2024, 1, 1), date(2024, 1, 3)], [1, 100])
axis.set_yscale('log')
axis.set_ylim(100, 1)
picked = chart(figure, pick='xy')
assert picked.contains(date(2024, 1, 2), 10)
ends = list(picked.x.range)
__all__ = ['ends']`
        },
        {
          name: 'refused',
          language: 'python',
          source:
            imports +
            `figure = Figure()
figure.add_subplot(projection='3d')
chart(figure, pick='xy')`
        }
      ]);
      expect(readExport(readFinished(runtime, 'categories'), 'categories', 'categories')).toBe(
        '["early", "late"]'
      );
      expect(readSvgFigure(runtime, 'categories').pickMap?.x?.kind).toBe('bands');
      const figure = readSvgFigure(runtime, 'dates');
      expect(figure.pick?.axes).toMatchObject([
        {kind: 'time', isDays: true, extent: [Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 3)]},
        {kind: 'number', extent: [1, 100]}
      ]);
      if (figure.pickMap?.y?.kind !== 'continuous') {
        throw new Error('The logarithmic pick has no continuous axis map.');
      }
      expect(figure.pickMap.y.scale).toBe('log');
      expect(figure.pickMap.y.range[0]).toBeLessThan(figure.pickMap.y.range[1]);
      expect(readError(runtime, 'refused')).toContain('rectilinear 2D');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'bound histogram picks keep bin edges, shared panels and native values through a reader move',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'bins',
          language: 'python',
          source: `from matplotlib.figure import Figure
from typerion.view import chart
figure = Figure()
axes = figure.subplots(1, 2, sharex=True)
for axis in axes:
    axis.hist(range(100), bins=[0, 20, 40, 60, 80, 100])
picked = chart(figure, pick='x', zoom=True)
assert picked.contains(50)
ends = list(picked.range)
__all__ = ['ends', 'picked']`
        }
      ]);
      const finished = readFinished(runtime, 'bins');
      const figure = readSvgFigure(runtime, 'bins');
      expect(figure.pickMap?.panels).toHaveLength(1);
      expect(figure.pickMap?.x).toMatchObject({
        kind: 'continuous',
        bins: {edges: [0, 20, 40, 60, 80, 100], closed: 'start'}
      });
      expect(readExport(finished, 'bins', 'ends')).toBe('[0, 100]');
      const control = finished.controls.find(control => control.kind === 'chartPick');
      if (control?.kind !== 'chartPick') {
        throw new Error('The histogram has no bound pick.');
      }
      expect(control.label).toBe('picked');
      expect(figure.pick?.bindingId).toBe(control.bindingId);
      const moved = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'bins' &&
          readExport(message, 'bins', 'ends') === '[40, 60]'
      );
      runtime.host.setControl('bins', control.id, {
        bindingId: control.bindingId,
        pick: [{kind: 'range', range: [40, 60]}]
      });
      await moved;
      const current = readSvgFigure(runtime, 'bins');
      if (current.chartId === undefined) {
        throw new Error('The bound histogram did not retain its axes.');
      }
      const redraw = await runtime.host.redrawChart('bins', current.chartId, {x: [40, 80]});
      expect(redraw?.pickMap?.x).toMatchObject({
        kind: 'continuous',
        domain: [40, 80],
        bins: {edges: [0, 20, 40, 60, 80, 100], closed: 'start'}
      });
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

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
    'project actual Matplotlib artists into complete, ordered data rows',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'projection',
          language: 'python',
          source: `from datetime import datetime, timezone
from matplotlib.figure import Figure
from typerion.view import chart

rows = chart.__globals__['_matplotlib_rows']
assert rows(Figure()) == []
empty = Figure()
empty.add_subplot()
assert rows(empty) == []

figure = Figure()
ax = figure.add_subplot()
ax.set_xlabel('Category')
ax.set_ylabel('Amount')
ax.plot(['a', 'b'], [1.12345678, 2], label='line')
ax.scatter(['a', 'b'], [3, 4], c=[10, 20], label='points')
figure.colorbar(ax.collections[0], ax=ax, label='Weight')
figure.add_subplot(122).plot([99], [99])
assert rows(figure) == [
    {'series': 'line', 'Category': 'a', 'Amount': 1.123457},
    {'series': 'line', 'Category': 'b', 'Amount': 2.0},
    {'series': 'points', 'Category': 'a', 'Amount': 3.0, 'Weight': 10.0},
    {'series': 'points', 'Category': 'b', 'Amount': 4.0, 'Weight': 20.0},
]

figure = Figure()
ax = figure.add_subplot()
scatter = ax.scatter([1, 2], [3, 4], c=[5, 6])
figure.colorbar(scatter, ax=ax)
assert rows(figure) == [{'x': 1.0, 'y': 3.0}, {'x': 2.0, 'y': 4.0}]

figure = Figure()
ax = figure.add_subplot()
ax.bar([0, 1], [3, -2], label='vertical')
ax.barh([2], [-4], left=1, label='horizontal')
ax.set_xticks([0, 1], ['zero', 'one'])
assert rows(figure) == [
    {'series': 'vertical', 'x': 'zero', 'y': 3.0},
    {'series': 'vertical', 'x': 'one', 'y': -2.0},
    {'series': 'horizontal', 'x': -3.0, 'y': 2.0},
]

figure = Figure()
ax = figure.add_subplot()
ax.plot([datetime(2025, 5, 28, tzinfo=timezone.utc), datetime(2025, 5, 29, 12, 30, tzinfo=timezone.utc)], [1, 2], label='one')
assert rows(figure) == [
    {'x': '2025-05-28', 'y': 1.0},
    {'x': '2025-05-29T12:30+00:00', 'y': 2.0},
]
ax.legend()
assert rows(figure)[0] == {'series': 'one', 'x': '2025-05-28', 'y': 1.0}

figure = Figure()
ax = figure.add_subplot(projection='3d')
ax.set_zlabel('Height')
ax.plot([1, 2], [3, 4], [5.12345678, 6], label='path')
ax.scatter([7], [8], [9], label='dots')
assert rows(figure) == [
    {'series': 'path', 'x': 1.0, 'y': 3.0, 'Height': 5.123457},
    {'series': 'path', 'x': 2.0, 'y': 4.0, 'Height': 6.0},
    {'series': 'dots', 'x': 7.0, 'y': 8.0, 'Height': 9.0},
]

figure = Figure()
ax = figure.add_subplot()
ax.plot([0, 1], [2, 3])
ax.set_xticks([0, 1], ['0', '1'])
assert rows(figure) == [{'x': 0.0, 'y': 2.0}, {'x': 1.0, 'y': 3.0}]

figure = Figure()
ax = figure.add_subplot()
ax.plot(range(10002), range(10002))
projected = rows(figure)
assert len(projected) == 10002
assert projected[10000:] == [{'x': 10000.0, 'y': 10000.0}, {'x': 10001.0, 'y': 10001.0}]

figure = Figure()
ax = figure.add_subplot(projection='3d')
ax.plot(range(10002), range(10002), range(10002))
projected = rows(figure)
assert len(projected) == 10002
assert projected[10000:] == [
    {'x': 10000.0, 'y': 10000.0, 'z': 10000.0},
    {'x': 10001.0, 'y': 10001.0, 'z': 10001.0},
]

figure = Figure()
ax = figure.add_subplot()
ax.set_xlabel('value')
ax.set_ylabel('value')
ax.plot([1], [2])
try:
    rows(figure)
except ValueError as error:
    assert str(error) == "This chart's data can't be shown: two columns are named value."
else:
    raise AssertionError('A duplicate column overwrote a projected value')

outcome = 'ok'
__all__ = ['outcome']`
        }
      ]);
      expect(readExport(readFinished(runtime, 'projection'), 'projection', 'outcome')).toBe('"ok"');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'project contour bands and lines with their labelled levels',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'contours',
          language: 'python',
          source: `from matplotlib.figure import Figure
from typerion.view import chart

rows = chart.__globals__['_matplotlib_rows']
values = [[0, 0, 0], [0, 2, 0], [0, 0, 0]]
figure = Figure()
ax = figure.add_subplot()
contours = ax.contourf(values, levels=[0, 1, 2])
figure.colorbar(contours, ax=ax, label='Temperature')
bands = rows(figure)
assert {row['Temperature'] for row in bands} == {'0 – 1', '1 – 2'}
assert all(0 <= row['x'] <= 2 and 0 <= row['y'] <= 2 for row in bands)

figure = Figure()
ax = figure.add_subplot()
ax.contour(values, levels=[0.5, 1.5])
lines = rows(figure)
assert {row['Level'] for row in lines} == {'0.5', '1.5'}
assert all(0 <= row['x'] <= 2 and 0 <= row['y'] <= 2 for row in lines)
outcome = 'ok'
__all__ = ['outcome']`
        }
      ]);
      expect(readExport(readFinished(runtime, 'contours'), 'contours', 'outcome')).toBe('"ok"');
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'hexbin details retain bin centers and counts without accepting unrelated offset transforms',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'hexagons',
          language: 'python',
          source: `from matplotlib.figure import Figure
from typerion.view import chart
figure = Figure()
axes = figure.subplots()
bins = axes.hexbin([1, 1, 3, 3, 3], [2, 2, 4, 4, 4], gridsize=(2, 2), mincnt=1)
figure.colorbar(bins, ax=axes, label='Days')
axes.set_xlabel('Day')
axes.set_ylabel('High')
chart(figure, pick='xy')`
        },
        {
          name: 'shifted',
          language: 'python',
          source: `from matplotlib.figure import Figure
from matplotlib.transforms import Affine2D
from typerion.view import chart
figure = Figure()
axes = figure.subplots()
bins = axes.hexbin([1, 3], [2, 4], gridsize=(2, 2), mincnt=1)
bins.set_offset_transform(Affine2D().translate(20, 30))
chart(figure)`
        }
      ]);
      const figure = readSvgFigure(runtime, 'hexagons');
      // Matplotlib pads its hexagon grid by a billionth, which a pick's range never shows.
      expect(figure.pick?.axes).toMatchObject([
        {kind: 'number', extent: [1, 3]},
        {kind: 'number', extent: [2, 4]}
      ]);
      expect(readMarks(figure).map(mark => mark.lines)).toEqual([
        ['Day: 1', 'High: 2', 'Days: 2'],
        ['Day: 3', 'High: 4', 'Days: 3']
      ]);
      expect(
        await runtime.host.queryTable('hexagons', {...RUNTIME_RECEIPT_QUERY, pageSize: 10})
      ).toMatchObject({
        rows: [
          ['1', '2', '2'],
          ['3', '4', '3']
        ]
      });
      expect(readSvgFigure(runtime, 'shifted').dataError).toContain("geometry isn't supported");
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'reference lines, shading and annotations leave the plotted values described',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        plottedCell('barRule', "ax.bar(['a', 'b', 'c'], [1, 3, 2])\nax.axhline(2, linestyle='--')"),
        plottedCell(
          'lineBand',
          'ax.plot([1, 2, 3], [1, 4, 9])\nax.fill_between([1, 2, 3], [0, 3, 8], [2, 5, 10], alpha=0.2)'
        ),
        plottedCell(
          'lineMarker',
          "ax.plot([1, 2, 3], [1, 4, 9])\nax.axvline(2)\nax.annotate('peak', xy=(3, 9), xytext=(2, 8), arrowprops={})"
        ),
        plottedCell('scatterNote', "ax.scatter([1, 2, 3], [3, 1, 2])\nax.text(2, 2, 'middle')")
      ]);
      for (const cellName of ['barRule', 'lineBand', 'lineMarker', 'scatterNote']) {
        const figure = readSvgFigure(runtime, cellName);
        expect(figure.marksError, cellName).toBeUndefined();
        expect(figure.dataError, cellName).toBeUndefined();
        expect(readMarks(figure), cellName).toHaveLength(3);
        expect(figure.data?.rowCount, cellName).toBe(3);
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'a chart backs its figure with every plotted value, and still draws when two columns share a name',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        plottedCell(
          'plotted',
          "ax.set_xlabel('step')\nax.plot(range(12000), [step * 2 for step in range(12000)], label='twice')"
        ),
        plottedCell('clashing', "ax.set_xlabel('value')\nax.set_ylabel('value')\nax.plot([1], [2])"),
        plottedCell(
          'missingDate',
          "import numpy as np\nax.plot(np.array(['2025-05-28', 'NaT', '2025-05-30'], dtype='datetime64[D]'), [1, 2, 3])"
        ),
        plottedCell(
          'missingCategory',
          "line, = ax.plot(['a', 'b'], [1, 2])\nline.set_xdata([0, float('nan')])"
        )
      ]);
      const plotted = readFinished(runtime, 'plotted').display;
      if (plotted?.kind !== 'svg' || plotted.data === undefined) {
        throw new Error('The chart did not publish its table backing.');
      }
      expect(plotted.markup).toContain('<svg');
      expect(plotted.data.columns.map(column => column.name)).toEqual(['step', 'y']);
      expect(plotted.marks).toBeUndefined();
      expect(plotted.marksError).toContain('runtime limits');
      expect(plotted.data.rowCount).toBe(12_000);
      const query: TableQuery = {
        search: '',
        filters: [],
        sorting: [{column: 'step', isDescending: true}],
        pageIndex: 0,
        pageSize: 1
      };
      expect(await runtime.host.queryTable('plotted', query)).toMatchObject({
        rows: [['11999', '23998']],
        rowCount: 12_000
      });

      const clashing = readFinished(runtime, 'clashing').display;
      expect(clashing).toMatchObject({
        kind: 'svg',
        dataError: "This chart's data can't be shown: two columns are named value."
      });
      expect(clashing).not.toHaveProperty('data');
      // A value the axes can't name keeps the chart and says only its data is missing.
      for (const cellName of ['missingDate', 'missingCategory']) {
        const display = readFinished(runtime, cellName).display;
        expect(display, cellName).toMatchObject({
          kind: 'svg',
          dataError: "This chart's data can't be shown: its plotted values couldn't be read."
        });
        expect(display?.kind === 'svg' ? display.markup : '', cellName).toContain('<svg');
      }
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'Altair country picks retain complete rows and rerun their native reader',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'world',
          language: 'python',
          source: `import json
import altair as alt
from typerion.view import chart
with open('/data/countries-110m.json') as file:
    topology = json.load(file)
rows = [{'country': shape['properties']['name']} for shape in topology['objects']['countries']['geometries']]
shapes = alt.UrlData('/data/countries-110m.json', format=alt.DataFormat(type='topojson', feature='countries'))
figure = alt.Chart(alt.Data(values=rows)).transform_lookup(
    lookup='country', from_=alt.LookupData(shapes, key='properties.name'), as_='shape',
).mark_geoshape().encode(shape=alt.Shape('shape:G')).project(type='equalEarth')
picked = chart(figure, pick='points')
__all__ = ['picked']`
        },
        {
          name: 'reader',
          language: 'python',
          source: `from cell.world import picked
names = ','.join(str(row['country']) for row in picked.rows)
__all__ = ['names']`
        }
      ]);
      const result = readFinished(runtime, 'world');
      if (result.display?.kind !== 'vega-lite') {
        throw new Error('The Altair map did not publish a Vega-Lite figure.');
      }
      expect(result.display.data?.rowCount).toBe(177);
      expect(readExport(readFinished(runtime, 'reader'), 'reader', 'names')).toBe('""');
      const binding = result.controls.find(control => control.kind === 'chartPick');
      if (binding?.kind !== 'chartPick') {
        throw new Error('The Altair map has no pick binding.');
      }
      const moved = runtime.waitFor(message => readExport(message, 'reader', 'names') === '"Brazil"');
      runtime.host.setControl('world', binding.id, {
        bindingId: binding.bindingId,
        pick: [{kind: 'points', points: [{series: 0, index: 29}]}]
      });
      await moved;
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test(
    'publishes real Altair inline and named data while preserving the authored chart',
    async () => {
      const runtime = startRuntime();
      const imports = `from typerion.view import chart
import altair as alt
rows = [{'day': 'Mon', 'rain': 3, 'station': 'North'}, {'day': 'Tue', 'rain': 1.25, 'station': 'South'}]
`;
      await runAndWait(runtime, [
        {
          name: 'inline',
          language: 'python',
          source:
            imports +
            `with alt.data_transformers.enable(consolidate_datasets=False):
    figure = alt.Chart(alt.Data(values=rows)).mark_bar(color='red').encode(x='day:N', y='rain:Q')
    chart(figure.properties(description='Authored description'), alt='Rainfall by day')`
        },
        {
          name: 'named',
          language: 'python',
          source:
            imports +
            `figure = alt.Chart(alt.NamedData(name='rainfall'), datasets={'rainfall': rows})
figure = figure.mark_point().encode(x='day:N', y='rain:Q').properties(description='Named rainfall')
chart(figure.configure_axis(labelFontSize=17))`
        },
        {
          name: 'altairZoomRefused',
          language: 'python',
          source:
            imports +
            `chart(alt.Chart(alt.Data(values=rows)).mark_bar().encode(x='day:N', y='rain:Q'), zoom=True)`
        },
        {
          name: 'altairPieAxisRefused',
          language: 'python',
          source:
            imports +
            `chart(alt.Chart(alt.Data(values=rows)).mark_arc().encode(theta='rain:Q', color='day:N'), pick='x')`
        }
      ]);
      for (const [name, description] of [
        ['inline', 'Rainfall by day'],
        ['named', 'Named rainfall']
      ] as const) {
        const display = readFinished(runtime, name).display;
        if (display?.kind !== 'vega-lite' || display.data === undefined) {
          throw new Error(`${name} did not publish its Altair backing: ${JSON.stringify(display)}`);
        }
        expect(JSON.parse(display.specJson)).toMatchObject({description});
        expect(display.data.columns.map(column => column.name)).toEqual(['day', 'rain', 'station']);
        expect(await runtime.host.queryTable(name, {...RUNTIME_RECEIPT_QUERY, pageSize: 10})).toMatchObject({
          rows: [
            ['Mon', '3', 'North'],
            ['Tue', '1.25', 'South']
          ],
          rowCount: 2
        });
      }
      expect(
        runtime.messages.findLast(message => readCellResult(message)?.name === 'altairZoomRefused')
      ).toMatchObject({type: 'cell-failed', name: 'altairZoomRefused'});
      // A pie has no axis, so its refusal says what it picks, spelled as Python writes the option.
      expect(
        runtime.messages.findLast(message => readCellResult(message)?.name === 'altairPieAxisRefused')
      ).toMatchObject({
        type: 'cell-failed',
        error: expect.stringContaining(
          "An Altair arc chart has no x axis to pick along. It picks its slices: pick='point' for one, or pick='points' for several."
        )
      });
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
  );

  test(
    'publish actual Plotly figures and their complete queryable rows',
    async () => {
      const runtime = startRuntime();
      const notebook = readNotebookFile(`---
typerion: 1
title: 'Python Plotly packages'
summary: ''
---

\`\`\`python {#packages}
import plotly.graph_objects as go
import numpy as np
figure = go.Figure(go.Scatter3d(x=np.array([1, 2]), y=[3, 4], z=[5, 6]))
\`\`\`

\`\`\`toml {.lock}
[pypi]
numpy = { version = "2.4.6", sha256 = "a292c1f5d7d8a2208cd5e94fc467604c131cabcd2fc14fed6eefde121e7fabdf" }
plotly = { version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3" }
\`\`\`
`).notebook;
      if (notebook === undefined) {
        throw new Error('The Plotly package notebook could not be read.');
      }
      const checker = createNotebookChecker({resolve: () => Promise.resolve({kind: 'missing'})});
      const checked = await checker.check(notebook);
      checker.dispose();
      if (checked.kind !== 'checked' || checked.result.built?.pythonPackages === undefined) {
        throw new Error(`The Plotly package notebook did not build: ${JSON.stringify(checked)}`);
      }
      const packages = checked.result.built.pythonPackages;
      const imports = `from typerion.view import chart
import plotly.graph_objects as go
`;
      await runAndWait(runtime, [
        ...['figure.show()', 'display(figure)', 'from IPython.display import display\ndisplay(figure)'].map(
          (ending, index) => ({
            name: `ordinary-${index}`,
            language: 'python' as const,
            packages,
            source: imports + `figure = go.Figure(go.Heatmap(z=[[1, 2], [3, 4]]))\n${ending}`
          })
        ),
        {
          name: 'defaults',
          language: 'python',
          packages,
          source: imports + 'chart(go.Figure(go.Heatmap(z=[[1, 2], [3, 4]])))'
        },
        {
          name: 'authored',
          language: 'python',
          packages,
          source: imports + "chart(go.Figure(go.Heatmap(z=[[1, 2], [3, 4]], colorscale='Greys')))"
        },
        {
          name: 'picked-range',
          language: 'python',
          packages,
          source:
            imports +
            `import numpy as np
figure = go.Figure(go.Histogram(x=np.arange(100), xbins=dict(start=0, end=100, size=20)))
selection = chart(figure, pick='x', label='Values')
ends = list(selection.range)
assert selection.contains(50)
__all__ = ['ends']`
        },
        {
          name: 'pie',
          language: 'python',
          packages,
          source:
            imports +
            `figure = go.Figure(go.Pie(labels=['A', 'B'], values=[2, 3]))
chart(figure, alt='Shares')`
        },
        {
          name: 'sankey',
          language: 'python',
          packages,
          source:
            imports +
            `figure = go.Figure(go.Sankey(node={'label': ['A', 'B', 'C']},
    link={'source': [0, 1], 'target': [1, 2], 'value': [4, 7]}))
chart(figure)`
        },
        {
          name: 'scatter3d',
          language: 'python',
          packages,
          source:
            imports +
            `import numpy as np
from datetime import date
figure = go.Figure(go.Scatter3d(x=[date(2025, 1, 1), date(2025, 1, 2)],
    y=np.array([3, 4]), z=np.array([5, 6]), mode='markers'))
chart(figure)`
        },
        {
          name: 'subplot',
          language: 'python',
          packages,
          source:
            imports +
            `figure = go.Figure(go.Scatter(x=[1, 2], y=[3, 4], xaxis='x2', yaxis='y2'))
figure.update_layout(template=go.layout.Template(layout=dict(xaxis2=dict(title='Second X'))), yaxis2=dict(title=dict(text='Second Y')))
chart(figure)`
        },
        {
          name: 'scene2',
          language: 'python',
          packages,
          source:
            imports +
            `figure = go.Figure(go.Scatter3d(x=[1, 2], y=[3, 4], z=[5, 6], scene='scene2'))
figure.update_layout(scene2=dict(xaxis_title='Scene X', yaxis_title='Scene Y', zaxis_title='Scene Z'))
chart(figure)`
        },
        {
          name: 'zoomRefused',
          language: 'python',
          packages,
          source: imports + `chart(go.Figure(go.Pie(labels=['A'], values=[1])), zoom=True)`
        },
        {
          name: 'picked-point',
          language: 'python',
          packages,
          source:
            imports +
            `selection = chart(go.Figure(go.Pie(labels=['A', 'B'], values=[2, 3])), pick='point')
__all__ = ['selection']`
        },
        {
          name: 'picked-points',
          language: 'python',
          packages,
          source:
            imports +
            `selection = chart(go.Figure(go.Scatter(x=[1, 2], y=[3, 4])), pick='points')
__all__ = ['selection']`
        },
        {
          name: 'picked-tree',
          language: 'python',
          packages,
          source:
            imports +
            `selection = chart(go.Figure(go.Treemap(labels=['North', 'South'], parents=['', ''], values=[2, 3])), pick='points')
__all__ = ['selection']`
        },
        {
          name: 'picked-geo',
          language: 'python',
          packages,
          source:
            imports +
            `selection = chart(go.Figure(go.Scattergeo(lon=[-100, 10], lat=[40, 50])), pick='point')
__all__ = ['selection']`
        },
        {
          name: 'picked-color',
          language: 'python',
          packages,
          source:
            imports +
            `picked = chart(go.Figure([
    go.Scatter(x=[1, 2], y=[3, 4], name='B'),
    go.Scatter(x=[1, 2], y=[5, 6], name='A'),
]), pick='color')
__all__ = ['picked']`
        },
        {
          name: 'color-reader',
          language: 'python',
          source: `from cell.picked_color import picked
summary = [picked.categories, picked.contains(['A', 'B']), picked.is_picked]
__all__ = ['summary']`
        },
        {
          name: 'pick-consumer',
          language: 'python',
          source: `from cell.picked_point import selection as point
from cell.picked_points import selection as points
initial = [point.is_picked, point.row, point.x, point.contains(1), points.is_picked, points.rows]
__all__ = ['initial']`
        },
        {
          name: 'pick3dRefused',
          language: 'python',
          packages,
          source: imports + `chart(go.Figure(go.Scatter3d(x=[1], y=[2], z=[3])), pick='point')`
        },
        {
          name: 'labelRefused',
          language: 'python',
          packages,
          source: imports + `chart(go.Figure(go.Pie(labels=['A'], values=[1])), label='Choice')`
        }
      ]);
      expectOrdinaryPlotlyFigures(runtime);
      const figures = ['defaults', 'authored'].map(name => {
        const display = readFinished(runtime, name).display;
        if (display?.kind !== 'plotly') {
          throw new Error(`${name} did not publish a Plotly heatmap.`);
        }
        return JSON.parse(display.figureJson) as {
          data: {colorscale?: [number, string][]}[];
          layout: {template: {layout: {colorscale: {sequential: [number, string][]}}}};
        };
      });
      expect(figures[0].layout.template.layout.colorscale.sequential.map(([, color]) => color)).toEqual(
        SEQUENTIAL_COLORS
      );
      expect(figures[0].data[0].colorscale).toBeUndefined();
      expect(figures[1].data[0].colorscale?.map(([, color]) => color)).toEqual([
        'rgb(255,255,255)',
        'rgb(240,240,240)',
        'rgb(217,217,217)',
        'rgb(189,189,189)',
        'rgb(150,150,150)',
        'rgb(115,115,115)',
        'rgb(82,82,82)',
        'rgb(37,37,37)',
        'rgb(0,0,0)'
      ]);
      await expectPlotlyColorPick(runtime);
      await expectPlotlyBacking(runtime);
      const ranged = readFinished(runtime, 'picked-range');
      expect(readExport(ranged, 'picked-range', 'ends')).toBe('[0, 99]');
      const rangeControl = ranged.controls.find(control => control.kind === 'chartPick');
      if (rangeControl?.kind !== 'chartPick') {
        throw new Error('The Plotly histogram has no axis pick.');
      }
      const movedRange = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'picked-range' &&
          readExport(message, 'picked-range', 'ends') === '[40, 60]'
      );
      runtime.host.setControl('picked-range', rangeControl.id, {
        bindingId: rangeControl.bindingId,
        pick: [{kind: 'range', range: [40, 60]}]
      });
      await movedRange;
      for (const [name, rows] of [
        [
          'picked-tree',
          [
            ['North', '', '2', ''],
            ['South', '', '3', '']
          ]
        ],
        [
          'picked-geo',
          [
            ['-100', '40', ''],
            ['10', '50', '']
          ]
        ]
      ] as const) {
        expect(await runtime.host.queryTable(name, {...RUNTIME_RECEIPT_QUERY, pageSize: 10})).toMatchObject({
          rows,
          rowCount: 2
        });
      }
      expect(
        runtime.messages.findLast(message => readCellResult(message)?.name === 'zoomRefused')
      ).toMatchObject({
        type: 'cell-failed',
        name: 'zoomRefused'
      });
      expect(readExport(readFinished(runtime, 'pick-consumer'), 'pick-consumer', 'initial')).toBe(
        '[false, null, null, false, false, []]'
      );
      for (const name of ['pick3dRefused', 'labelRefused']) {
        expect(runtime.messages.findLast(message => readCellResult(message)?.name === name)).toMatchObject({
          type: 'cell-failed',
          name
        });
      }
    },
    PYODIDE_PACKAGES_TEST_TIMEOUT_MS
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
    'keep opaque Python figures usable in another Python cell',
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
__all__ = ['figure']`
        },
        {
          name: 'consumer',
          language: 'python',
          source: `from cell.objects import figure
total = sum(figure.payload)
__all__ = ['total']`
        }
      ]);
      expect(readSvg(readFinished(runtime, 'objects')).getAttribute('aria-label')).toBe(alt);
      const consumer = readFinished(runtime, 'consumer');
      expect(readExport(consumer, 'consumer', 'total')).toBe('5');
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
axes.bar([20], [3], bottom=1, width=4)
axes.set_xlim(10, 30)
axes.set_ylim(1, 9)
axes.set_xlabel('Across')
axes.set_ylabel('Along')
chart(figure, zoom=True)`
        }
      ]);
      const display = readSvgFigure(runtime, 'figure');
      if (display.zoom === undefined || display.zoom.x === undefined || display.zoom.y === undefined) {
        throw new Error('The cropped Matplotlib figure did not publish its zoom geometry.');
      }
      expectSavedPlotCoordinates(display.markup, display.zoom);
      const marks = readMarks(display);
      expect(marks).toHaveLength(4);
      expect(marks[0].lines).toEqual(['Across: 10', 'Along: 1']);
      expect(marks[0].x).toBeCloseTo(display.zoom.x.range[0], SAVED_SVG_DECIMALS);
      expect(marks[0].y).toBeCloseTo(display.zoom.y.range[0], SAVED_SVG_DECIMALS);
      const bar = marks[3];
      if (bar.box === undefined) {
        throw new Error('The saved bar did not publish its rectangle.');
      }
      const [left, right] = display.zoom.x.range;
      const [bottom, top] = display.zoom.y.range;
      expect(bar.x).toBeCloseTo((left + right) / 2, SAVED_SVG_DECIMALS);
      expect(bar.y).toBeCloseTo(bottom + ((top - bottom) * 3) / 8, SAVED_SVG_DECIMALS);
      expect(bar.box[0]).toBeCloseTo(left + (right - left) * 0.4, SAVED_SVG_DECIMALS);
      expect(bar.box[1]).toBeCloseTo(bottom, SAVED_SVG_DECIMALS);
      expect(bar.box[2]).toBeCloseTo(left + (right - left) * 0.6, SAVED_SVG_DECIMALS);
      expect(bar.box[3]).toBeCloseTo(bar.y, SAVED_SVG_DECIMALS);
      const redraw = await runtime.host.redrawChart('figure', readChartId(runtime, 'figure'), {
        x: [12, 24],
        y: [2, 8]
      });
      if (redraw === undefined) {
        throw new Error('The cropped retained figure was not redrawn.');
      }
      expectSavedPlotCoordinates(redraw.markup, redraw.zoom);
      const redrawnMarks = readMarks(redraw);
      expect(redrawnMarks.map(mark => mark.lines)).toEqual([
        ['Across: 20', 'Along: 5'],
        ['Across: 20', 'Along: 4']
      ]);
      expect(redrawnMarks[0].x).not.toBeCloseTo(marks[1].x, SAVED_SVG_DECIMALS);
      expect(display.data).toMatchObject({rowCount: 4});
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'describe real dated scatter points and retain all rows when redraw details exceed the cap',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        plottedCell(
          'dated',
          `from datetime import date
ax.set_xlabel('Day')
ax.set_ylabel('Rain (mm)')
ax.scatter([date(2025, 5, 28), date(2025, 5, 29)], [1.25, 2.5])`
        ),
        plottedCell(
          'atTextCap',
          `ax.plot([0], [0], label=chr(0x1f600) * ${MAX_TEXT_LENGTH / 2})
ax.plot([1], [1], label='other')`
        ),
        plottedCell(
          'overTextCap',
          `ax.plot([0], [0], label=chr(0x1f600) * ${MAX_TEXT_LENGTH / 2 + 1})
ax.plot([1], [1], label='other')`
        ),
        plottedCell(
          'unsupported',
          'from matplotlib.patches import Circle\nax.add_patch(Circle((0.5, 0.5), 0.2))'
        ),
        plottedCell(
          'clipped',
          `ax.plot([0, 1, 2], [0, 1, 2])
ax.set_xlim(0, 1)`
        ),
        {
          name: 'many',
          language: 'python',
          source: `from matplotlib.figure import Figure
from typerion.view import chart
figure = Figure()
ax = figure.add_subplot()
ax.plot(range(${MAX_CHART_MARKS + 1}), range(${MAX_CHART_MARKS + 1}))
ax.set_xlim(0, 10)
ax.set_ylim(0, ${MAX_CHART_MARKS})
chart(figure, zoom=True)`
        }
      ]);
      const dated = readSvgFigure(runtime, 'dated');
      expect(readMarks(dated).map(mark => mark.lines)).toEqual([
        ['Day: May 28, 2025', 'Rain (mm): 1.25'],
        ['Day: May 29, 2025', 'Rain (mm): 2.5']
      ]);
      expect(dated.data).toMatchObject({rowCount: 2});
      const clipped = readSvgFigure(runtime, 'clipped');
      expect(readMarks(clipped).map(mark => mark.lines)).toEqual([
        ['x: 0', 'y: 0'],
        ['x: 1', 'y: 1']
      ]);
      expect(clipped.data).toMatchObject({rowCount: 3});
      expect(readMarks(readSvgFigure(runtime, 'atTextCap'))).toHaveLength(2);
      expect(readSvgFigure(runtime, 'overTextCap')).toMatchObject({marksError: expect.any(String)});
      const unsupported = readSvgFigure(runtime, 'unsupported');
      expect(unsupported).toMatchObject({
        kind: 'svg',
        dataError: expect.any(String),
        marksError: expect.any(String)
      });
      const many = readSvgFigure(runtime, 'many');
      expect(readMarks(many)).toHaveLength(11);
      expect(many.data).toMatchObject({rowCount: MAX_CHART_MARKS + 1});
      const redraw = await runtime.host.redrawChart('many', readChartId(runtime, 'many'), {
        x: [0, MAX_CHART_MARKS]
      });
      if (redraw === undefined) {
        throw new Error('The retained figure did not return its marks refusal.');
      }
      expect(redraw.marks).toBeUndefined();
      expect(redraw).toMatchObject({marksError: expect.any(String)});
      const reset = await runtime.host.redrawChart('many', readChartId(runtime, 'many'), undefined);
      if (reset === undefined) {
        throw new Error('The retained figure did not reset its drawing.');
      }
      expect(readMarks(reset)).toHaveLength(11);
      expect(reset.marksError).toBeUndefined();
      expect(await runtime.host.queryTable('many', RUNTIME_RECEIPT_QUERY)).toMatchObject({
        rowCount: MAX_CHART_MARKS + 1
      });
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

function expectOrdinaryPlotlyFigures(runtime: Runtime): void {
  const expected = readFinished(runtime, 'defaults').display;
  for (const name of ['ordinary-0', 'ordinary-1', 'ordinary-2']) {
    expect(readFinished(runtime, name).display).toEqual(expected);
  }
}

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

function readSvgFigure(runtime: Runtime, name: string) {
  const display = readFinished(runtime, name).display;
  if (display?.kind !== 'svg') {
    throw new Error(`The native ${name} figure did not publish its SVG.`);
  }
  return display;
}

function readMarks(figure: {readonly marks?: readonly ChartMark[]}): readonly ChartMark[] {
  if (figure.marks === undefined) {
    throw new Error('The native figure did not publish its mark details.');
  }
  return figure.marks;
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

function plottedCell(name: string, plotting: string) {
  return {
    name,
    language: 'python',
    source: `from matplotlib.figure import Figure
from typerion.view import chart

figure = Figure()
ax = figure.add_subplot()
${plotting}
chart(figure)`
  } as const;
}

/** @sideEffect Queries each native figure's complete table. */
async function expectPlotlyBacking(runtime: Runtime): Promise<void> {
  for (const [name, columns, rows] of [
    [
      'pie',
      ['Label', 'Value'],
      [
        ['A', '2'],
        ['B', '3']
      ]
    ],
    [
      'sankey',
      ['From', 'To', 'Value'],
      [
        ['A', 'B', '4'],
        ['B', 'C', '7']
      ]
    ],
    [
      'scatter3d',
      ['x', 'y', 'z'],
      [
        ['2025-01-01', '3', '5'],
        ['2025-01-02', '4', '6']
      ]
    ],
    [
      'subplot',
      ['Second X', 'Second Y'],
      [
        ['1', '3'],
        ['2', '4']
      ]
    ],
    [
      'scene2',
      ['Scene X', 'Scene Y', 'Scene Z'],
      [
        ['1', '3', '5'],
        ['2', '4', '6']
      ]
    ]
  ] as const) {
    const display = readFinished(runtime, name).display;
    if (display?.kind !== 'plotly' || display.data === undefined) {
      throw new Error(
        `${name} did not publish its table backing: ${JSON.stringify(display, ['kind', 'dataError'])}`
      );
    }
    expect(display.data.columns.map(column => column.name)).toEqual(columns);
    expect(display.data.rowCount).toBe(2);
    expect(await runtime.host.queryTable(name, {...RUNTIME_RECEIPT_QUERY, pageSize: 10})).toMatchObject({
      rows,
      rowCount: 2
    });
  }
}

/** @sideEffect Changes the legend pick and waits for its native reader. */
async function expectPlotlyColorPick(runtime: Runtime): Promise<void> {
  const colorControl = readFinished(runtime, 'picked-color').controls.find(
    control => control.kind === 'chartPick'
  );
  if (colorControl?.kind !== 'chartPick') {
    throw new Error('The Plotly legend has no pick binding.');
  }
  const initialColor = '[["B", "A"], [true, true], false]';
  expect(readExport(readFinished(runtime, 'color-reader'), 'color-reader', 'summary')).toBe(initialColor);
  for (const [pick, expected] of [
    [[{kind: 'categories', categories: ['B']}], '[["B"], [false, true], true]'],
    [[{kind: 'all'}], initialColor]
  ] as const) {
    const boundary = runtime.messages.length;
    const moved = runtime.waitFor(
      message =>
        runtime.messages.indexOf(message) >= boundary && readCellResult(message)?.name === 'color-reader'
    );
    runtime.host.setControl('picked-color', colorControl.id, {bindingId: colorControl.bindingId, pick});
    expect(readExport(await moved, 'color-reader', 'summary')).toBe(expected);
  }
}

/** @sideEffect Checks a notebook that imports the locked module, to build its Python packages. */
async function buildPackages(module: string, lock: string) {
  const notebook = readNotebookFile(`---
typerion: 1
title: Packages
summary: ''
---

\`\`\`python {#imports}
import ${module}
\`\`\`

\`\`\`toml {.lock}
${lock}
\`\`\`
`).notebook;
  if (notebook === undefined) {
    throw new Error('The package notebook could not be read.');
  }
  const checker = createNotebookChecker({resolve: () => Promise.resolve({kind: 'missing'})});
  const checked = await checker.check(notebook);
  checker.dispose();
  if (checked.kind !== 'checked' || checked.result.built?.pythonPackages === undefined) {
    throw new Error(`The package notebook did not build: ${JSON.stringify(checked)}`);
  }
  return checked.result.built.pythonPackages;
}
