import {afterAll, describe, expect, inject, test, vi} from 'vite-plus/test';

import type {FileAnswer} from '#/createRuntimeHost.ts';
import {
  disposers,
  readCellResult,
  readExport,
  readFixture,
  SANDBOX_ORIGIN,
  startRuntime
} from '#/runtimeHost.fixture.ts';
import type {CellResult, Runtime} from '#/runtimeHost.fixture.ts';
import {readTransportPick} from '#/sandbox/pickTransport.ts';
import {revivePickData} from '#/sandbox/pickValue.ts';
import RUN_CELL from '#/sandbox/r/runCell.R?raw';
import {readRValue, writeRLiteral} from '#/sandbox/r/rValues.ts';
import type {RJsNode} from '#/sandbox/r/rValues.ts';
import {loadWebR} from '#/sandbox/r/webR.ts';
import {attachTableColumns} from '#/sandbox/tableColumns.ts';
import {describeUnreadUrl} from '#/sandbox/urlReads.ts';
import type {ChartMark} from '#/schemas/displays.ts';
import {MAX_CHART_MARKS, MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import type {RunCell, RuntimeMessage} from '#/schemas/messages.ts';
import {CATEGORY_COLORS} from '#/theme.ts';

/*
 * Types.
 */

type LockName = 'first' | 'repinned';

/*
 * Constants.
 */

/** webR's build of CRAN for the R webR runs. */
const REPO_URL = 'https://repo.r-wasm.org/bin/emscripten/contrib/4.6/';

const WEBR_URL = 'https://webr.r-wasm.org/v0.6.0/';

const WEBR_CORE_FILES = ['webr.mjs', 'webr-worker.js', 'R.js', 'R.wasm', 'libRblas.so', 'libRlapack.so'];

/** The canvas writes SVG coordinates rounded to hundredths of a point. */
const SVG_COORDINATE_SCALE = 100;

/** Long enough to download webR from its CDN and start R. */
const WEBR_TEST_TIMEOUT_MS = 120_000;

/** Long enough to start webR and install a package and its dependencies from webR's CRAN. */
const WEBR_PACKAGES_TIMEOUT_MS = 300_000;

const STARS_CSV = 'name,peak\nVega,500\n';

/** `data/moons.csv` at a new pin, which R replaces the old one with. */
const NEW_MOONS_CSV = 'name,peak\nDeneb,700\n';

/** The sentence for a listed file a cell builds the path of as it runs. */
const BUILT_STARS =
  "This cell builds the path `data/stars.csv` as it runs, and Typerion loads only the files a cell names. Write `'data/stars.csv'` in the cell as text.";

/** A run's first and last message, with the package cost between them. */
const RUN_BOUNDS: ReadonlySet<RuntimeMessage['type']> = new Set([
  'cell-started',
  'cell-package-cost',
  'cell-finished'
]);

const NATIVE_POINT_CASES = [
  {
    library: 'base',
    name: 'scatter',
    imports: '',
    kinds: ['point', 'points'],
    plot: 'plot(1:3, c(3, 7, 5), xlab = "Kind", ylab = "Value", pch = 16)',
    pointSummary:
      'paste(picked$is_picked, picked$row$Value, picked$x, paste(picked$contains(c(1, 2, 3)), collapse = ","))',
    pointExpected: '"TRUE 7 2 FALSE,TRUE,FALSE"',
    pointsSummary:
      'paste(picked$is_picked, paste(picked$rows$Kind, collapse = ","), paste(picked$rows$Value, collapse = ","))',
    pointsExpected: '"TRUE 1,2 3,7"'
  },
  {
    library: 'lattice',
    name: 'scatter',
    imports: '',
    kinds: ['point', 'points'],
    plot: 'lattice::xyplot(Value ~ Kind, data.frame(Kind = 1:3, Value = c(3, 7, 5)), xlab = "Kind", ylab = "Value")',
    pointSummary:
      'paste(picked$is_picked, picked$row$Value, picked$x, paste(picked$contains(c(1, 2, 3)), collapse = ","))',
    pointExpected: '"TRUE 7 2 FALSE,TRUE,FALSE"',
    pointsSummary:
      'paste(picked$is_picked, paste(picked$rows$Kind, collapse = ","), paste(picked$rows$Value, collapse = ","))',
    pointsExpected: '"TRUE 1,2 3,7"'
  },
  {
    library: 'ggplot',
    name: 'scatter',
    imports: 'library(ggplot2)',
    kinds: ['point', 'points'],
    plot: 'ggplot(data.frame(Day = as.Date("2025-01-01") + 0:2, Value = c(3, 7, 5)), aes(Day, Value)) + geom_point()',
    pointSummary:
      'paste(picked$is_picked, picked$row$Value, format(picked$x), picked$contains(as.Date("2025-01-02")))',
    pointExpected: '"TRUE 7 2025-01-02 TRUE"',
    pointsSummary:
      'paste(picked$is_picked, paste(picked$rows$Value, collapse = ","), inherits(picked$rows$Day, "Date"))',
    pointsExpected: '"TRUE 3,7 TRUE"'
  },
  {
    library: 'ggplot',
    name: 'donut',
    imports: 'library(ggplot2)',
    kinds: ['point', 'points'],
    plot: 'ggplot(data.frame(Kind = c("A", "B", "C"), Value = c(3, 7, 5)), aes(2, Value, fill = Kind)) + geom_col() + coord_polar(theta = "y") + xlim(0.5, 2.5)',
    pointSummary: 'paste(picked$is_picked, picked$row$Value, picked$x, picked$contains("B"))',
    pointExpected: '"TRUE 7 B TRUE"',
    pointsSummary:
      'paste(picked$is_picked, paste(picked$rows$Kind, collapse = ","), paste(picked$rows$Value, collapse = ","))',
    pointsExpected: '"TRUE A,B 3,7"'
  }
] as const;

/*
 * Tests.
 */

afterAll(() => {
  vi.unstubAllGlobals();
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

test(
  'R reads constants beside an owned TypeScript input',
  async () => {
    const runtime = startRuntime();
    const sha256 = 'a'.repeat(64);
    const nativeModule = `typerion:_/${sha256}/examples/ratios/ratio`;
    const cells: readonly RunCell[] = [
      {
        name: 'constants',
        javascript: "import {ratio} from 'typerion:examples/ratios';\nexport const result = ratio;"
      }
    ];
    const runId = runtime.host.run(cells, undefined, {
      dependencies: {
        imports: {'typerion:examples/ratios': 'entry'},
        importsByCell: {constants: ['typerion:examples/ratios']},
        modules: [
          {specifier: 'math', javascript: 'export const GOLDEN_RATIO = 1.618033988749895;', imports: []},
          {specifier: 'source', javascript: 'export const base = 2;', imports: []},
          {
            specifier: 'entry',
            javascript: `export {ratio} from '${nativeModule}';`,
            imports: [nativeModule]
          }
        ],
        notebooks: [
          {
            specifier: 'typerion:examples/ratios',
            sha256,
            entryModule: 'entry',
            cells: [
              {module: 'source', cell: {name: 'source'}},
              {
                module: nativeModule,
                cell: {name: 'ratio'},
                language: 'r',
                source: "#' @export\nratio <- typerion.constants.math::GOLDEN_RATIO + cell.source::base",
                imports: ['cell:source', 'typerion:constants/math']
              }
            ],
            imports: {'typerion:constants/math': 'math'},
            moduleUrlByPackage: {}
          }
        ]
      }
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const result = runtime.messages.find(message => readCellResult(message)?.name === 'constants');
    expect(
      result && readExport(result, 'constants', 'result'),
      JSON.stringify(runtime.messages.filter(message => message.type === 'cell-failed'))
    ).toBe('3.618033988749895');
  },
  WEBR_TEST_TIMEOUT_MS
);

/** One runtime for the suite, whose R starts once, as a notebook's does, so the tests hold one R. */
const shared: {runtime: Runtime | undefined; withFiles: Runtime | undefined} = {
  runtime: undefined,
  withFiles: undefined
};

/**
 * The locks of the suite's runtime with files, by name. A test that reads a file by its literal path
 * reads `data/moons.csv`, so `data/stars.csv` reaches R only when a test names it.
 */
const files: {locks: Readonly<Record<LockName, Readonly<Record<string, string>>>> | undefined} = {
  locks: undefined
};

// Each test downloads webR from its CDN, or reads it from the browser's cache, so these need the network.
describe('R cells, with webR live from its CDN', () => {
  test(
    'svg exports raw markup and shares the one-face rule with native charts and tables',
    async () => {
      const markup =
        '<svg viewBox="0 0 40 40" role="img" aria-label="Gauge"><circle cx="20" cy="20" r="12" /></svg>';
      const svg = `typerion::svg('${markup}')`;
      const refusals = [
        {name: 'twice', source: `${svg}\n${svg}`, message: 'the second SVG'},
        {name: 'then-chart', source: `${svg}\ntyperion::chart(plot(1:3))`, message: 'Put the chart'},
        {name: 'then-table', source: `${svg}\ntyperion::table(data.frame(x = 1))`, message: 'Put the table'},
        {name: 'after-table', source: `typerion::table(data.frame(x = 1))\n${svg}`, message: 'Put the SVG'},
        {name: 'invalid', source: 'typerion::svg("<div>not SVG</div>")', message: 'starting with <svg>'}
      ];
      const {results} = await runShared([
        {name: 'gauge', language: 'r', source: svg},
        ...refusals.map(({name, source}) => ({name, language: 'r' as const, source})),
        {name: 'reset', language: 'r', source: svg}
      ]);
      for (const name of ['gauge', 'reset']) {
        expect(readSvgDisplay(results, name)).toEqual({kind: 'svg', markup});
      }
      for (const {name, message} of refusals) {
        expect(readError(results.find(result => result.name === name))).toContain(message);
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test.each(
    NATIVE_POINT_CASES.flatMap(chart =>
      chart.kinds.map(pick => ({
        ...chart,
        pick,
        summary: pick === 'point' ? chart.pointSummary : chart.pointsSummary,
        expected: pick === 'point' ? chart.pointExpected : chart.pointsExpected
      }))
    )
  )(
    '$library $name $pick picks retain native rows and predicates',
    async ({library, name, imports, pick, plot, summary, expected}) => {
      const cellName = `${library}${name}${pick}`;
      const {runtime, results} = await runShared([
        {
          name: cellName,
          language: 'r',
          source: `${imports}
#' @export
picked <- typerion::chart(${plot}, pick = "${pick}")`
        },
        {
          name: 'reader',
          language: 'r',
          source: `picked <- cell.${cellName}::picked
#' @export
summary <- ${summary}`
        }
      ]);
      const display = readSvgDisplay(results, cellName);
      expect(display.data?.rowCount).toBe(3);
      expect(display.marks).toHaveLength(3);
      const binding = display.pick;
      if (binding === undefined) {
        throw new Error('The native marks have no pick binding.');
      }
      const boundary = runtime.messages.length;
      const moved = runtime.waitFor(
        message => runtime.messages.indexOf(message) >= boundary && readCellResult(message)?.name === 'reader'
      );
      const parts =
        pick === 'point'
          ? ([{kind: 'point', point: {series: 0, index: 1}}] as const)
          : ([
              {
                kind: 'points',
                points: [
                  {series: 0, index: 1},
                  {series: 0, index: 0}
                ]
              }
            ] as const);
      runtime.host.setControl(cellName, binding.controlId, {
        bindingId: binding.bindingId,
        pick: parts
      });
      const changed = await moved;
      expect(readExport(changed, 'reader', 'summary')).toBe(expected);
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'sf country shapes retain their full rows through native point picks',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'world',
          language: 'r',
          source: `library(ggplot2)
world <- sf::st_read('/data/countries-110m.json', layer = 'countries', crs = 4326, quiet = TRUE)
world <- suppressWarnings(sf::st_wrap_dateline(world))[, 'name']
names(world)[names(world) == 'name'] <- 'country'
#' @export
picked <- typerion::chart(ggplot(world) + geom_sf() + coord_sf(crs = '+proj=eqearth'), pick = 'points')`
        },
        {
          name: 'reader',
          language: 'r',
          source: `picked <- cell.world::picked
#' @export
names <- paste(picked$rows$country, collapse = ',')`
        }
      ]);
      const display = readSvgDisplay(results, 'world');
      expect(display.data?.rowCount).toBe(177);
      expect(display.marks).toHaveLength(177);
      expect(readExports(results[1])).toEqual([['names', '""']]);
      const binding = display.pick;
      if (binding === undefined) {
        throw new Error('The sf map has no pick binding.');
      }
      const moved = runtime.waitFor(message => readExport(message, 'reader', 'names') === '"Brazil"');
      runtime.host.setControl('world', binding.controlId, {
        bindingId: binding.bindingId,
        pick: [{kind: 'points', points: [{series: 0, index: 29}]}]
      });
      await moved;
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'ggplot violin color picks preserve legend order, native predicates and clear refusals',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'violin',
          language: 'r',
          source: `library(ggplot2)
data <- data.frame(Kind = rep(c("clear", "cloudy"), each = 15), Value = rep(1:15, 2))
plot <- ggplot(data, aes(Kind, Value, fill = Kind)) + geom_violin() +
  scale_fill_manual(values = c(clear = "red", cloudy = "blue"), breaks = c("cloudy", "clear"), name = "Weather")
picked <- typerion::chart(plot, pick = "color", label = "Kinds")
#' @export
summary <- paste(paste(picked$categories, collapse = ","), picked$contains("clear"), picked$contains("cloudy"))`
        },
        {
          name: 'unnamed',
          language: 'r',
          source: `library(ggplot2)
typerion::chart(ggplot(data.frame(x = 1:3, y = 1:3), aes(x, y)) + geom_point(), pick = "color")`
        },
        {
          name: 'base-color',
          language: 'r',
          source: 'typerion::chart(plot(1:3), pick = "color")'
        }
      ]);
      const display = readSvgDisplay(results, 'violin');
      expect(display.pickMap?.legend).toEqual({
        categories: ['cloudy', 'clear'],
        colors: ['#0000FF', '#FF0000'],
        extent: 'across'
      });
      expect(readExports(results[0])).toContainEqual(['summary', '"cloudy,clear TRUE TRUE"']);
      expect(results.filter(result => result.type === 'cell-failed').map(result => result.name)).toEqual([
        'unnamed',
        'base-color'
      ]);
      if (display.pick === undefined) {
        throw new Error('The violin has no bound color pick.');
      }
      const binding = display.pick;
      const moved = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'violin' &&
          readExport(message, 'violin', 'summary') === '"clear TRUE FALSE"'
      );
      runtime.host.setControl('violin', binding.controlId, {
        bindingId: binding.bindingId,
        pick: [{kind: 'categories', categories: ['clear']}]
      });
      await moved;
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'Plotly date range picks keep native dates through reader changes',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'date-range',
          language: 'r',
          source: `library(plotly)
days <- as.Date("2025-01-01") + 0:9
picked <- typerion::chart(plot_ly(x = days, y = 0:9, type = "scatter", mode = "lines"), pick = "x")
stopifnot(inherits(picked$range, "Date"), picked$contains(days[5]))
#' @export
ends <- paste(picked$range, collapse = ",")`
        }
      ]);
      expect(readExports(results[0])).toContainEqual(['ends', '"2025-01-01,2025-01-10"']);
      const display = readPlotlyDisplay(results, 'date-range');
      const binding = readMixedBinding(display);
      expect(binding.axes).toMatchObject([{kind: 'time', isDays: true}]);
      const moved = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'date-range' &&
          readExport(message, 'date-range', 'ends') === '"2025-01-03,2025-01-07"'
      );
      runtime.host.setControl('date-range', binding.controlId, {
        bindingId: binding.bindingId,
        pick: [{kind: 'range', range: [Date.UTC(2025, 0, 3), Date.UTC(2025, 0, 7)]}]
      });
      await moved;
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'native bound picks project histogram bins and shared ggplot and lattice panels',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'bins',
          language: 'r',
          source: `library(ggplot2)
picked <- typerion::chart(ggplot(data.frame(v = 0:99), aes(v)) +
  geom_histogram(breaks = c(0, 20, 40, 60, 80, 100)), pick = "x")
stopifnot(picked$contains(50))
#' @export
ends <- picked$range`
        },
        {
          name: 'facets',
          language: 'r',
          source: `library(ggplot2)
data <- data.frame(v = rep(0:99, 2), g = rep(c("a", "b"), each = 100))
picked <- typerion::chart(ggplot(data, aes(v, v)) + geom_point() + facet_wrap(~g), pick = "x")`
        },
        {
          name: 'lattice',
          language: 'r',
          source: `data <- data.frame(v = rep(0:99, 2), g = rep(c("a", "b"), each = 100))
picked <- typerion::chart(lattice::xyplot(v ~ v | g, data), pick = "x")`
        }
      ]);
      expect(readSvgDisplay(results, 'bins').pickMap?.x).toMatchObject({
        kind: 'continuous',
        bins: {edges: [0, 20, 40, 60, 80, 100], closed: 'end'}
      });
      for (const name of ['facets', 'lattice']) {
        expect(readSvgDisplay(results, name).pickMap?.panels).toHaveLength(1);
      }
      const bins = results.find(result => result.name === 'bins');
      if (bins?.type !== 'cell-finished') {
        throw new Error(`The bound histogram did not finish: ${JSON.stringify(bins)}`);
      }
      expect(readExport(bins, 'bins', 'ends')).toBe('[0, 100]');
      const control = bins.controls.find(control => control.kind === 'chartPick');
      if (control?.kind !== 'chartPick') {
        throw new Error('The R histogram has no bound pick.');
      }
      expect(control.label).toBe('picked');
      const moved = runtime.waitFor(
        message =>
          message.type === 'cell-finished' &&
          message.name === 'bins' &&
          readExport(message, 'bins', 'ends') === '[20, 60]'
      );
      runtime.host.setControl('bins', control.id, {
        bindingId: control.bindingId,
        pick: [{kind: 'range', range: [20, 60]}]
      });
      await moved;
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'share only picked facet scales and preserve lattice logarithmic values',
    async () => {
      const {results} = await runShared([
        ...(['ggplot', 'lattice'] as const).flatMap(library =>
          (['x', 'xy'] as const).map(pick => ({
            name: `${library}-${pick}`,
            language: 'r' as const,
            source: `library(ggplot2)
data <- data.frame(x = rep(1:3, 2), y = c(1:3, 101:103), g = rep(c("a", "b"), each = 3))
figure <- ${library === 'ggplot' ? 'ggplot(data, aes(x, y)) + geom_point() + facet_wrap(~g, scales = "free_y")' : 'lattice::xyplot(y ~ x | g, data, scales = list(y = list(relation = "free")))'}
picked <- typerion::chart(figure, pick = "${pick}")`
          }))
        ),
        ...([10, 2] as const).map(base => ({
          name: `log-${base}`,
          language: 'r' as const,
          source: `picked <- typerion::chart(lattice::xyplot(c(1, 10, 100) ~ c(1, 10, 100),
  scales = list(x = list(log = ${base}))), pick = "x")
#' @export
ends <- picked$range`
        }))
      ]);
      for (const library of ['ggplot', 'lattice']) {
        expect(readSvgDisplay(results, `${library}-x`).pickMap?.panels).toHaveLength(1);
        expect(readSvgDisplay(results, `${library}-xy`).pickMap?.panels).toBeUndefined();
      }
      for (const base of [10, 2]) {
        const name = `log-${base}`;
        const result = results.find(result => result.name === name);
        if (result?.type !== 'cell-finished') {
          throw new Error(`The logarithmic chart failed: ${JSON.stringify(result)}`);
        }
        const exported = readExport(result, name, 'ends');
        if (exported === undefined) {
          throw new Error('The logarithmic chart did not export its range.');
        }
        const range = JSON.parse(exported) as number[];
        expect(range[0]).toBeCloseTo(1);
        expect(range[1]).toBeCloseTo(100);
        expect(readSvgDisplay(results, name).pickMap?.x).toMatchObject({scale: 'log'});
      }
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'bound native picks retain R dates, categories and both xy ranges after a reader move',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'days',
          language: 'r',
          source: `library(ggplot2)
picked <- typerion::chart(ggplot(data.frame(day = as.Date(c("2025-05-28", "2025-05-30")), rain = c(2, 4)),
  aes(day, rain)) + geom_point(), pick = "x")
#' @export
ends <- format(picked$range)`
        },
        {
          name: 'groups',
          language: 'r',
          source: `picked <- typerion::chart(barplot(c(3, 5), names.arg = c("A", "B")), pick = "x")
#' @export
groups <- picked$categories`
        },
        {
          name: 'plane',
          language: 'r',
          source: `picked <- typerion::chart(lattice::xyplot(c(2, 4, 6) ~ c(1, 2, 3)), pick = "xy")
#' @export
ends <- c(picked$x$range, picked$y$range)
#' @export
inside <- picked$contains(c(1, 2, 3), c(2, 4, 6))`
        }
      ]);
      const moves = [
        {
          name: 'days',
          key: 'ends',
          before: '["2025-05-28", "2025-05-30"]',
          after: '["2025-05-29", "2025-05-30"]',
          pick: [{kind: 'range', range: [Date.UTC(2025, 4, 29), Date.UTC(2025, 4, 30)]}]
        },
        {
          name: 'groups',
          key: 'groups',
          before: '["A", "B"]',
          after: '"B"',
          pick: [{kind: 'categories', categories: ['B']}]
        },
        {
          name: 'plane',
          key: 'ends',
          before: '[1, 3, 2, 6]',
          after: '[2, 3, 4, 6]',
          pick: [
            {kind: 'range', range: [2, 3]},
            {kind: 'range', range: [4, 6]}
          ]
        }
      ] as const;
      for (const move of moves) {
        const result = results.find(result => result.name === move.name);
        if (result?.type !== 'cell-finished') {
          throw new Error(`The native chart failed: ${JSON.stringify(result)}`);
        }
        expect(readExport(result, move.name, move.key)).toBe(move.before);
        const control = result.controls.find(control => control.kind === 'chartPick');
        if (control?.kind !== 'chartPick') {
          throw new Error('The native chart has no bound pick.');
        }
        const moved = runtime.waitFor(
          message =>
            message.type === 'cell-finished' &&
            message.name === move.name &&
            readExport(message, move.name, move.key) === move.after
        );
        runtime.host.setControl(move.name, control.id, {bindingId: control.bindingId, pick: move.pick});
        const finished = await moved;
        if (move.name === 'plane' && finished.type === 'cell-finished') {
          expect(readExport(finished, 'plane', 'inside')).toBe('[false, true, true]');
        }
      }
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'read a public URL with read.csv',
    async () => {
      const url = `${inject('beaconOrigin')}/stars.csv`;
      const {results} = await runShared([
        {
          name: 'stars-from-url',
          language: 'r',
          source: `stars <- read.csv(${JSON.stringify(url)})\n#' @export\npeak <- stars$peak[1]\n`
        }
      ]);

      expect(results.map(result => [result.name, result.type === 'cell-failed' ? result.error : ''])).toEqual(
        [['stars-from-url', '']]
      );
      expect(readExports(results[0])).toEqual([['peak', '500']]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "read a public URL through readr, jsonlite, curl's download and download.file once curl is installed",
    async () => {
      const origin = inject('beaconOrigin');
      const csv = JSON.stringify(`${origin}/stars.csv`);
      const blocked = `${origin}/private-stars.csv`;
      const {results} = await runShared([
        {
          name: 'with-readr',
          language: 'r',
          source: `library(curl)\n#' @export\npeak <- readr::read_csv(${csv}, show_col_types = FALSE)$peak[1]\n`
        },
        {
          name: 'with-jsonlite',
          language: 'r',
          source: `library(curl)\n#' @export\npeak <- jsonlite::fromJSON(${JSON.stringify(`${origin}/stars.json`)})$peak[1]\n`
        },
        {
          name: 'with-curl',
          language: 'r',
          source: `saved <- tempfile()\ncurl::curl_download(${csv}, saved)\n#' @export\npeak <- read.csv(saved)$peak[1]\n`
        },
        {
          name: 'with-download',
          language: 'r',
          source: `library(curl)\nsaved <- tempfile()\ndownload.file(${csv}, saved, quiet = TRUE)\n#' @export\npeak <- read.csv(saved)$peak[1]\n`
        },
        {
          name: 'blocked-readr',
          language: 'r',
          source: `library(curl)\nstars <- readr::read_csv(${JSON.stringify(blocked)}, show_col_types = FALSE)\n`
        }
      ]);

      expect(
        results.map(result => [
          result.name,
          result.type === 'cell-failed' ? result.error : readExports(result)
        ])
      ).toEqual([
        ['with-readr', [['peak', '500']]],
        ['with-jsonlite', [['peak', '500']]],
        ['with-curl', [['peak', '500']]],
        ['with-download', [['peak', '500']]],
        ['blocked-readr', `Error: ${describeUnreadUrl(blocked)}`]
      ]);
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'word a read no answer came back from, name the status of one the site refused, and leave tryCatch catching',
    async () => {
      const origin = inject('beaconOrigin');
      const blocked = `${origin}/private-stars.csv`;
      const missing = `${origin}/missing-stars.csv`;
      const unreachable = 'http://127.0.0.1:1/stars.csv';
      const {results} = await runShared([
        {name: 'blocked-csv', language: 'r', source: `stars <- read.csv(${JSON.stringify(blocked)})\n`},
        {name: 'blocked-lines', language: 'r', source: `stars <- readLines(${JSON.stringify(blocked)})\n`},
        {
          name: 'blocked-download',
          language: 'r',
          source: `download.file(${JSON.stringify(blocked)}, tempfile(), quiet = TRUE)\n`
        },
        {
          name: 'unreachable-url',
          language: 'r',
          source: `con <- url(${JSON.stringify(unreachable)})\nstars <- readLines(con)\n`
        },
        {name: 'missing-csv', language: 'r', source: `stars <- read.csv(${JSON.stringify(missing)})\n`},
        {
          name: 'caught',
          language: 'r',
          source: `#' @export\ncaught <- tryCatch({ read.csv(${JSON.stringify(blocked)}); 'read' }, error = function(e) 'caught')\n`
        }
      ]);
      const errors = Object.fromEntries(
        results.map(result => [result.name, result.type === 'cell-failed' ? result.error : ''])
      );

      expect(errors).toEqual({
        'blocked-csv': `Error: ${describeUnreadUrl(blocked)}`,
        'blocked-lines': `Error: ${describeUnreadUrl(blocked)}`,
        'blocked-download': `Error: ${describeUnreadUrl(blocked)}`,
        'unreachable-url': `Error: ${describeUnreadUrl(unreachable)}`,
        'missing-csv': `Error: \`${missing}\` answered with status 404, so it couldn't be read.`,
        caught: ''
      });
      expect(readExports(results.find(result => result.name === 'caught'))).toEqual([['caught', '"caught"']]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'releases unretained picks while a retained native closure still exports its pick',
    async () => {
      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      try {
        await webR.evalRVoid(RUN_CELL);
        const {result} = await shelter.captureR(
          `{
            data <- list(kind = "axis", axis = NULL, part = list(kind = "range", range = c(2, 5)))
            finalized <- new.env(parent = emptyenv())
            finalized$count <- 0
            finalize <- function(value) finalized$count <- finalized$count + 1
            local({
              temporary <- .typerion$pick_value(data)
              reg.finalizer(temporary, finalize)
            })
            held <- local({
              picked <- .typerion$pick_value(data)
              function() picked
            })
            gc()
            gc()
            c(finalized$count == 1, identical(.typerion$to_js(held())$t, "pick"))
          }`,
          {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
        );
        expect(await result.toJs()).toMatchObject({values: [true, true]});
      } finally {
        await shelter.purge();
        webR.close();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'checks the pinned webR address helper and fails loudly on an incompatible result',
    async () => {
      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      try {
        await webR.evalRVoid(RUN_CELL);
        const {result} = await shelter.captureR(
          `{
            a <- new.env(parent = emptyenv())
            b <- new.env(parent = emptyenv())
            stable <- identical(.typerion$pick_address(a), .typerion$pick_address(a))
            distinct <- !identical(.typerion$pick_address(a), .typerion$pick_address(b))
            ns <- asNamespace("webr")
            original <- get("obj_address", envir = ns)
            unlockBinding("obj_address", ns)
            assign("obj_address", function(x) NULL, envir = ns)
            lockBinding("obj_address", ns)
            failed <- tryCatch({.typerion$pick_address(a); FALSE}, error = function(e) TRUE)
            unlockBinding("obj_address", ns)
            assign("obj_address", original, envir = ns)
            lockBinding("obj_address", ns)
            c(stable, distinct, failed)
          }`,
          {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
        );
        expect(await result.toJs()).toMatchObject({values: [true, true, true]});
      } finally {
        await shelter.purge();
        webR.close();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'exports extracted time-pick ranges without losing milliseconds',
    async () => {
      const first = 1001;
      const last = Date.parse('9999-12-31T23:59:59.999Z');
      const range = [first, last] as const;
      const pick = revivePickData({
        kind: 'axis',
        axis: {kind: 'time', channel: 'x', title: 'Time', extent: range, isDays: false},
        part: {kind: 'range', range}
      });
      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      try {
        await webR.evalRVoid(RUN_CELL);
        const {result} = await shelter.captureR(
          `{ selected <- ${writeRLiteral(pick)}; .typerion$to_js(selected$range) }`,
          {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
        );
        expect(readRValue((await result.toJs()) as RJsNode)?.value).toEqual([
          new Date(first),
          new Date(last)
        ]);
      } finally {
        await shelter.purge();
        webR.close();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'serializes issued picks without forcing classed or promised metadata',
    async () => {
      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      try {
        await webR.evalRVoid(RUN_CELL);
        const {result} = await shelter.captureR(
          `{
            data <- list(kind = "axis", axis = NULL, part = list(kind = "range", range = c(2, 5)))
            vapply(c("classed", "promised"), function(kind) {
              value <- .typerion$pick_value(data)
              issued_id <- .typerion$to_js(value)$id
              metadata_forced <- FALSE
              data_forced <- FALSE
              touch <- function() {
                metadata_forced <<- TRUE
                if (exists(".data", envir = value, inherits = FALSE)) rm(".data", envir = value)
                makeActiveBinding(".data", function(replacement) {
                  data_forced <<- TRUE
                  data
                }, value)
                issued_id
              }
              if (identical(kind, "classed")) {
                assign("length.typerion_test_id", function(x) { touch(); 1L }, envir = .GlobalEnv)
                value$.id <- structure(issued_id, class = "typerion_test_id")
              } else {
                delayedAssign(".id", touch(), eval.env = environment(), assign.env = value)
              }
              encoded <- .typerion$to_js(value)
              identical(encoded$t, "pick") && identical(encoded$id, issued_id) &&
                !metadata_forced && !data_forced
            }, logical(1))
          }`,
          {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
        );
        expect(await result.toJs()).toMatchObject({values: [true, true]});
      } finally {
        await shelter.purge();
        webR.close();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'matches point picks against factor labels while excluding missing values',
    async () => {
      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      try {
        await webR.evalRVoid(RUN_CELL);
        const {result} = await shelter.captureR(
          `{
            word <- .typerion$pick_value(list(kind = "point", isPicked = TRUE,
              x = "a", row = list(value = "a")))
            number <- .typerion$pick_value(list(kind = "point", isPicked = TRUE,
              x = 1, row = list(value = 1)), category_keys = list(text = "1"))
            c(word$contains(factor(c("a", "b", NA_character_))),
              number$contains(factor(c("1", "2", NA_character_))))
          }`,
          {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
        );
        expect(await result.toJs()).toMatchObject({values: [true, false, false, true, false, false]});
      } finally {
        await shelter.purge();
        webR.close();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'rejects reconstructed seals without losing genuine peers',
    async () => {
      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      try {
        await webR.evalRVoid(RUN_CELL);
        const {result} = await shelter.captureR(
          `{
            data <- list(kind = "axis", axis = NULL, part = list(kind = "range", range = c(2, 5)))
            genuine <- .typerion$pick_value(data)
            peer <- .typerion$pick_value(data)
            issued_id <- .typerion$to_js(genuine)$id
            forged <- new.env(parent = emptyenv())
            forged$.id <- issued_id
            forged$.data <- list(kind = "axis", axis = NULL, part = list(kind = "range", range = c(8, 9)))
            attributes(forged) <- attributes(genuine)
            old_seal <- attr(genuine, ".typerion_pick", exact = TRUE)
            if (is.environment(old_seal)) {
              seal <- list2env(list(value = forged, data = forged$.data, id = forged$.id),
                parent = parent.env(old_seal))
              lockEnvironment(seal, bindings = TRUE)
              attr(forged, ".typerion_pick") <- seal
            }
            copied <- new.env(parent = emptyenv())
            copied$.id <- issued_id
            copied$.data <- data
            attributes(copied) <- attributes(genuine)
            active <- new.env(parent = emptyenv())
            active$.id <- issued_id
            makeActiveBinding(".data", function(value) stop("active binding"), active)
            class(active) <- "typerion_pick"
            .typerion$to_js(list(
              forged = forged, copied = copied, active = active, genuine = genuine, alias = genuine, peer = peer,
              picks = list(genuine, peer, genuine)))
          }`,
          {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
        );
        const returned = readRValue((await result.toJs()) as RJsNode)?.value as Record<string, unknown>;
        expect(returned.forged).toBeUndefined();
        expect(returned.copied).toBeUndefined();
        expect(returned.active).toBeUndefined();
        expect(returned.genuine).toBe(returned.alias);
        expect(readTransportPick(returned.genuine)).toMatchObject({part: {kind: 'range', range: [2, 5]}});
        expect(readTransportPick(returned.peer)).toMatchObject({part: {kind: 'range', range: [2, 5]}});
        expect((returned.picks as unknown[])[0]).toBe(returned.genuine);
        expect((returned.picks as unknown[])[1]).toBe(returned.peer);
        expect((returned.picks as unknown[])[2]).toBe(returned.genuine);
      } finally {
        await shelter.purge();
        webR.close();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'retains a closure-held pick after its creator namespace is retired',
    async () => {
      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      try {
        await webR.evalRVoid(RUN_CELL);
        const {result} = await shelter.captureR(
          `{
            held <- local({
              picked <- .typerion$pick_value(list(kind = "axis", axis = NULL,
                part = list(kind = "range", range = c(2, 5))))
              .typerion$register("cell.creator", list(picked = picked))
              function() picked
            })
            .typerion$drop("cell.creator")
            gc()
            gc()
            .typerion$to_js(list(retired = !isNamespaceLoaded("cell.creator"),
              inside = held()$contains(3), outside = held()$contains(6), value = held()))
          }`,
          {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
        );
        const returned = readRValue((await result.toJs()) as RJsNode)?.value as Record<string, unknown>;
        expect(returned).toMatchObject({retired: true, inside: true, outside: false});
        expect(readTransportPick(returned.value)).toMatchObject({part: {kind: 'range', range: [2, 5]}});
      } finally {
        await shelter.purge();
        webR.close();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'exposes point rows as one-row data frames without changing their private records',
    async () => {
      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      try {
        await webR.evalRVoid(RUN_CELL);
        const {result} = await shelter.captureR(
          `{
            date <- as.POSIXct(1, origin = "1970-01-01", tz = "UTC")
            reference <- new.env(parent = emptyenv())
            file <- .typerion$file_value("/tmp/file", "file", 1, "text/plain",
              reference_keys = "key", namespaces = "cell.owner", generations = 1)
            opaque <- structure("value", class = "opaque")
            row <- list(x = 4, label = "a", date = date, nested = list(list(1), list()),
              missing = NULL, reference = reference, array = c(1, 2), file = file, opaque = opaque)
            point <- .typerion$pick_value(list(kind = "point", isPicked = TRUE, x = 4, row = row))
            empty <- .typerion$pick_value(list(kind = "point", isPicked = TRUE, x = 4, row = list()))
            frame <- data.frame(x = 4)
            selected <- .typerion$pick_value(list(kind = "point", isPicked = TRUE, x = 4, row = frame))
            unpicked <- .typerion$pick_value(list(kind = "point", isPicked = FALSE, x = NULL, row = NULL))
            encoded_row <- .typerion$to_js(point$row)
            encoded_data <- .typerion$to_js(point)$data
            private_row <- encoded_data$values[[which(encoded_data$names == "row")]]
            encoded_file <- encoded_row$columns[[which(encoded_row$names == "file")]]$values[[1]]
            c(is.data.frame(point$row), nrow(point$row) == 1, identical(point$row[1, "x"], 4),
              identical(point$row$label, "a"), identical(point$row$date, date),
              identical(point$row$nested[[1]], row$nested), is.null(point$row$missing[[1]]),
              identical(point$row$reference[[1]], reference), identical(point$row$array[[1]], c(1, 2)),
              identical(private_row$t, "object"), nrow(empty$row) == 1, ncol(empty$row) == 0,
              identical(selected$row, frame), is.null(unpicked$row),
              identical(point$row$file[[1]], file), identical(point$row$opaque[[1]], opaque),
              identical(encoded_file$t, "file"), identical(encoded_file$key, "key"))
          }`,
          {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
        );
        expect(await result.toJs()).toMatchObject({values: Array(18).fill(true)});
      } finally {
        await shelter.purge();
        webR.close();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'start R from checked core files, which read a file R needs later only once it is checked',
    async () => {
      const networkFetch = globalThis.fetch;
      const fetched: string[] = [];
      vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
        fetched.push(input);
        return networkFetch(input, init);
      });

      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      const {result} = await shelter.captureR(
        'format(as.POSIXct("2026-11-06 12:00", tz = "UTC"), tz = "America/Los_Angeles", usetz = TRUE)',
        {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
      );
      const formatted = await result.toJs();
      await webR.evalRVoid(RUN_CELL);
      const {result: dropped} = await shelter.captureR(
        `{
        .typerion$register("cell.gone", list(value = 1))
        .typerion$register("cell.kept", list(value = 2))
        assign("cell.gone", list(language = "r"), envir = .typerion$imported)
        .typerion$drop("cell.gone")
        .typerion$drop("cell.unknown")
        c(isNamespaceLoaded("cell.gone"),
          exists("cell.gone", envir = .typerion$imported, inherits = FALSE),
          cell.kept::value == 2)
      }`,
        {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
      );
      const namespaces = await dropped.toJs();
      const nestedPick = revivePickData({
        kind: 'axis',
        axis: {
          kind: 'category',
          channel: 'x',
          title: 'Value',
          categories: ['1e-7', 'true'],
          isOrdered: false
        },
        part: {kind: 'categories', categories: ['1e-7', 'true']}
      });
      const point = (x: unknown) =>
        revivePickData({kind: 'point', isPicked: true, row: {x, nested: [[1], []]}, x});
      const numericPoint = point(1);
      const booleanPoint = point(true);
      const datePoint = point(new Date(0));
      const points = revivePickData({kind: 'points', rows: [{nested: [[1], []]}]});
      const emptyPoints = revivePickData({
        kind: 'points',
        rows: attachTableColumns([], [{name: 'nested', type: 'other', hasBlank: false}])
      });
      const millisecondPoint = point(new Date(1001));
      const datedRow = {x: new Date(1001), nested: {date: new Date(2001)}};
      const datedPoint = revivePickData({kind: 'point', isPicked: true, row: datedRow, x: datedRow.x});
      const datedPoints = revivePickData({
        kind: 'points',
        rows: [{date: new Date(3001)}, {date: new Date(4001)}]
      });
      const {result: picked} = await shelter.captureR(
        `{
          data <- list(kind = "axis", axis = NULL, part = list(kind = "range", range = c(2, 5), open = "end"))
          first <- .typerion$pick_value(data, 123)
          second <- .typerion$pick_value(data, 123)
          category <- .typerion$pick_value(list(kind = "axis", axis = NULL,
            part = list(kind = "categories", categories = c("true", "1"))), 124)
          c(identical(first, second), first$contains(c(2, 5)),
            category$contains(c(TRUE, FALSE)), category$contains(c(1, 2)),
            category$contains(c("true", "True")),
            local({rows <- ${writeRLiteral([{selected: nestedPick}])};
              c(inherits(rows$selected[[1]], "typerion_pick"),
                identical(.typerion$to_js(rows)$columns[[1]]$values[[1]]$t, "pick"),
                rows$selected[[1]]$contains(c(1e-7, 2e-7))) }),
            local({p <- ${writeRLiteral(numericPoint)}; b <- ${writeRLiteral(booleanPoint)};
              d <- ${writeRLiteral(datePoint)}; many <- ${writeRLiteral(points)};
              category <- ${writeRLiteral(nestedPick)};
              encoded <- .typerion$to_js(p)$data;
              row <- encoded$values[[which(encoded$names == "row")]];
              ms <- ${writeRLiteral(millisecondPoint)};
              empty <- ${writeRLiteral(emptyPoints)};
              stopifnot(is.data.frame(many$rows), nrow(many$rows) == 1,
                is.data.frame(empty$rows), nrow(empty$rows) == 0,
                identical(names(empty$rows), names(many$rows)),
                identical(many$rows$nested[[1]], list(list(1), list())),
                !ms$contains(as.POSIXct(1.0011, origin = "1970-01-01", tz = "UTC")),
                all(ms$contains(list(as.POSIXct(1.001, origin = "1970-01-01", tz = "UTC"), 1001, "1001"))),
                identical(.typerion$to_js(list(a = 1, 2, 3))$t, "array"),
                length(.typerion$to_js(list(a = 1, 2, 3))$values) == 3,
                identical(.typerion$to_js(list(a = 1, a = 2))$t, "array"),
                identical(.typerion$to_js(structure(list(1, 2), names = c("", "a")))$t, "object"));
              nested <- row$values[[which(row$names == "nested")]];
              c(p$contains(list(1, "1", TRUE, "1.0")),
                b$contains(list(TRUE, 1, "true")),
                d$contains(list(as.POSIXct(0, origin = "1970-01-01", tz = "UTC"), 0, "0", 1)),
                category$contains(list(TRUE, 1e-7, FALSE, 2e-7)),
                identical(p$row$nested[[1]], list(list(1), list())),
                identical(nested$t, "array"), identical(nested$values[[1]]$t, "array"),
                identical(nested$values[[2]]$t, "array"),
                identical(many$rows$nested[[1]], list(list(1), list())),
                identical(.typerion$to_js(many)$data$values[[2]]$t, "table")) }))
        }`,
        {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
      );
      const pickedValues = await picked.toJs();
      const {result: roundtrip} = await shelter.captureR(
        `{
          p <- ${writeRLiteral(datedPoint)}
          many <- ${writeRLiteral(datedPoints)}
          forged <- structure(list(.id = .typerion$to_js(p)$id, .data = list(kind = "invalid")), class = "typerion_pick")
          changed <- ${writeRLiteral(new Date(1001))}
          changed[1] <- as.POSIXct(2, origin = "1970-01-01", tz = "UTC")
          .typerion$to_js(list(forged = forged, point = p, alias = p, points = many,
            changed = changed, bounds = ${writeRLiteral([new Date('0001-01-01T00:00:00.001Z'), new Date('9999-12-31T23:59:59.999Z')])}))
        }`,
        {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
      );
      const returned = readRValue((await roundtrip.toJs()) as RJsNode)?.value as Record<string, unknown>;
      expect(returned.forged).toBeUndefined();
      expect(returned.point).toBe(returned.alias);
      expect(readTransportPick(returned.point)).toMatchObject({
        kind: 'point',
        x: new Date(1001),
        row: {x: new Date(1001), nested: {date: new Date(2001)}}
      });
      expect(readTransportPick(returned.points)).toMatchObject({
        kind: 'points',
        rows: [{date: new Date(3001)}, {date: new Date(4001)}]
      });
      expect(returned.changed).toEqual(new Date(2000));
      expect(returned.bounds).toEqual([
        new Date('0001-01-01T00:00:00.001Z'),
        new Date('9999-12-31T23:59:59.999Z')
      ]);
      await shelter.purge();
      webR.close();
      vi.unstubAllGlobals();

      expect(formatted).toMatchObject({values: ['2026-11-06 04:00:00 PST']});
      expect(namespaces).toMatchObject({values: [false, false, true]});
      expect(pickedValues).toMatchObject({
        values: [
          true,
          true,
          false,
          true,
          false,
          true,
          false,
          true,
          false,
          true,
          true,
          true,
          false,
          true,
          true,
          false,
          false,
          true,
          false,
          false,
          true,
          true,
          true,
          false,
          true,
          true,
          false,
          false,
          true,
          true,
          true,
          true,
          true,
          true
        ]
      });
      expect(fetched).toEqual(WEBR_CORE_FILES.map(file => `${WEBR_URL}${file}`));
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'keeps R namespaces and body state across targeted runs',
    async () => {
      const runtime = startRuntime();
      const a = {
        name: 'a',
        language: 'r' as const,
        source: `if (!exists("runs", envir = globalenv(), inherits = FALSE)) {
  assign("runs", c(a = 0, b = 0, c = 0), envir = globalenv())
}
runs["a"] <<- runs["a"] + 1
#' @export
value <- 1`
      };
      const b = {
        name: 'b',
        language: 'r' as const,
        source: `runs["b"] <<- runs["b"] + 1
#' @export
value <- cell.a::value * 2
#' @export
counts <- paste(runs, collapse = ":")`
      };
      const c = {
        name: 'c',
        language: 'r' as const,
        source: `runs["c"] <<- runs["c"] + 1
#' @export
counts <- paste(runs, collapse = ":")
#' @export
token <- 71`
      };
      const cells = [a, b, c];
      const run = async (manifest: readonly RunCell[], execute?: readonly string[]) => {
        const from = runtime.messages.length;
        const runId = runtime.host.run(manifest, undefined, execute === undefined ? undefined : {execute});
        await waitSince(runtime, from, message => message.type === 'run-finished' && message.runId === runId);
        return runtime.messages.slice(from);
      };

      const initial = await run(cells);
      expect(initial.flatMap(message => readExport(message, 'c', 'counts') ?? [])).toEqual(['"1:1:1"']);

      const unrelated = await run(cells, ['c']);
      expect(unrelated.flatMap(message => (message.type === 'cell-started' ? [message.name] : []))).toEqual([
        'c'
      ]);
      expect(unrelated.flatMap(message => readExport(message, 'c', 'counts') ?? [])).toEqual(['"1:1:2"']);

      const probe: RunCell = {
        name: 'probe',
        language: 'r',
        source: `#' @export
values <- paste(cell.a::value, cell.b::value, cell.c::token, sep = ":")`
      };
      const kept = await run([...cells, probe], ['probe']);
      expect(kept.flatMap(message => readExport(message, 'probe', 'values') ?? [])).toEqual(['"1:2:71"']);

      const edited = [{...a, source: a.source.replace('value <- 1', 'value <- 7')}, b, c];
      const changed = await run(edited, ['a', 'b']);
      expect(changed.flatMap(message => (message.type === 'cell-started' ? [message.name] : []))).toEqual([
        'a',
        'b'
      ]);
      expect(changed.flatMap(message => readExport(message, 'b', 'counts') ?? [])).toEqual(['"2:2:2"']);
      expect(changed.flatMap(message => readExport(message, 'b', 'value') ?? [])).toEqual(['14']);
      const refreshed = await run([...edited, probe], ['probe']);
      expect(refreshed.flatMap(message => readExport(message, 'probe', 'values') ?? [])).toEqual([
        '"7:14:71"'
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'read a TypeScript signal, share their own names, and run again with the cells below when it changes',
    async () => {
      const {runtime, from, results, since} = await runShared(readFixture('r'));

      const byName = new Map(results.map(result => [result.name, result]));
      const scaledUp = byName.get('scaled-up');
      const reader = byName.get('reader');
      expect(readExports(scaledUp)).toEqual([
        ['doubled', '4'],
        ['label', '"4 m"'],
        ['missing', 'true']
      ]);
      expect(readExports(reader)).toEqual([['message', '"4 m from 4"']]);
      const rerun = await waitSince(
        runtime,
        from,
        message => readExport(message, 'reader', 'message') === '"10 m from 10"'
      );
      expect(rerun.type).toBe('cell-finished');
      expect(since().flatMap(message => (message.type === 'cell-log' ? message.entries : []))).toEqual([
        {level: 'log', text: 'scaled 4'},
        {level: 'log', text: 'scaled 10'}
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "fail in R's own words, and say why a name they read isn't there",
    async () => {
      const {results, since} = await runShared(readFixture('r-errors'));
      const byName = new Map(results.map(result => [result.name, result]));

      expect(readError(byName.get('boom'))).toBe("Error in divide(0): can't divide by zero");
      expect(readError(byName.get('top-level'))).toBe('Error: at the top');
      expect(byName.get('reads-boom')).toMatchObject({type: 'cell-skipped', blockedBy: 'boom'});
      expect(readError(byName.get('wants-function'))).toBe(
        [
          "Error: 'describe' is not an exported object from 'namespace:cell.source'",
          "cell.source's describe is a function, which only TypeScript cells can import."
        ].join('\n')
      );
      expect(readError(byName.get('wants-unshared'))).toBe(
        [
          "Error: 'hidden' is not an exported object from 'namespace:cell.source'",
          'cell.source shares value. Export a name from that cell to share it.'
        ].join('\n')
      );
      expect(readError(byName.get('marks-missing'))).toBe(
        'Error: nowhere is marked @export, but the cell never defines it.'
      );
      expect(readError(byName.get('greedy'))).toMatch(
        /^R ran out of memory: a browser gives it 2 GB at most\. Work on less data at once\.\n\nError in numeric\(6e\+08\): cannot allocate vector of length 600000000$/
      );
      expect(readError(byName.get('typo'))).toMatch(/^Error: line 2:0: unexpected end of input/);
      expect(readExports(byName.get('chatty'))).toEqual([['quiet', '"still runs"']]);
      expect(
        since().flatMap(message =>
          message.type === 'cell-log' && message.name === 'chatty' ? message.entries : []
        )
      ).toEqual([
        {level: 'info', text: 'hello'},
        {level: 'warn', text: 'Warning: careful'}
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'nested empty and populated table columns survive an R to TypeScript to R round trip',
    async () => {
      const {results} = await runShared(readFixture('r-nested-tables'));
      for (const name of ['nested', 'bridge', 'seen']) {
        expect(results.find(result => result.name === name)).toMatchObject({type: 'cell-finished'});
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'keep what values mean across languages, and keep R code in R',
    async () => {
      const {results} = await runShared(readFixture('r-values'));
      const byName = new Map(results.map(result => [result.name, result]));

      for (const name of ['given', 'seen', 'uses-code', 'back', 'roundtrip']) {
        expect(byName.get(name)).toMatchObject({type: 'cell-finished'});
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'stop when asked, after which R starts afresh and the cells it lost run again',
    async () => {
      const runtime = readSharedRuntime();
      const from = runtime.messages.length;
      const since = (): readonly RuntimeMessage[] => runtime.messages.slice(from);
      const runId = runtime.host.run(readFixture('r-stop'));
      await runtime.waitFor(message => message.type === 'cell-started' && message.name === 'spin');
      runtime.host.stopCell('spin');

      const spin = await waitSince(runtime, from, message => readCellResult(message)?.name === 'spin');
      const reader = await waitSince(
        runtime,
        from,
        message => readExport(message, 'reader', 'shown') === '21'
      );

      expect(readError(readCellResult(spin))).toBe(
        'This cell was stopped before it finished. R starts afresh for the next run.'
      );
      expect(reader.type).toBe('cell-finished');
      expect(readNames(since(), 'before')).toEqual(['cell-finished', 'cell-finished']);
      expect(readNames(since(), 'spin')).toEqual(['cell-failed']);
      expect(since().some(message => message.type === 'run-finished' && message.runId === runId)).toBe(true);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  // Downloads Pyodide from its CDN as well.
  test(
    "read Python cells' values, share their own with Python, and say which names stay code",
    async () => {
      const {results} = await runShared(readFixture('r-python'));
      const byName = new Map(results.map(result => [result.name, result]));

      expect(readExports(byName.get('r-reads'))).toEqual([
        ['plus', '8'],
        ['twice', 'R function']
      ]);
      expect(readExports(byName.get('py-reads'))).toEqual([['result', '80']]);
      expect(readError(byName.get('py-wants-code'))).toContain(
        "cell.r_reads's twice is an R function, which only R cells can import."
      );
      expect(readError(byName.get('r-wants-code'))).toContain(
        "cell.py_source's halve is a Python function, which only Python cells can import."
      );
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'reports the native missing package without guessing from ordinary errors or false requires',
    async () => {
      const {results} = await runShared([
        {
          name: 'missing-namespace',
          language: 'r',
          source: `name <- paste0("notapackage", "dynamicanywhere")
loadNamespace(name)`
        },
        {name: 'ordinary-error', language: 'r', source: 'stop("notapackageordinaryanywhere")'},
        {
          name: 'false-requires',
          language: 'r',
          source: `name <- paste0("notapackage", "requireanywhere")
#' @export
namespace <- requireNamespace(name, quietly = TRUE)
#' @export
attached <- require(name, character.only = TRUE, quietly = TRUE)`
        }
      ]);
      const byName = new Map(results.map(result => [result.name, result]));

      expect(byName.get('missing-namespace')).toMatchObject({
        type: 'cell-failed',
        package: {ecosystem: 'cran', name: 'notapackagedynamicanywhere'}
      });
      expect(byName.get('ordinary-error')).toMatchObject({type: 'cell-failed'});
      expect(byName.get('ordinary-error')).not.toHaveProperty('package');
      expect(Object.fromEntries(readExports(byName.get('false-requires')))).toEqual({
        attached: 'false',
        namespace: 'false'
      });
    },
    WEBR_TEST_TIMEOUT_MS
  );

  // Downloads glue from webR's build of CRAN as well.
  test(
    "install a package on first use, report its archive's hash for the lock, and run only the pinned bytes",
    async () => {
      const {results, since} = await runShared(readFixture('r-packages'));
      const byName = new Map(results.map(result => [result.name, result]));
      const messages = since();
      const reported = messages.flatMap(message =>
        message.type === 'cell-packages' ? [[message.name, message.packages] as const] : []
      );
      const costs = messages.flatMap(message =>
        message.type === 'cell-package-cost'
          ? [[message.name, message.packages, message.bytes > 0] as const]
          : []
      );

      expect(readExports(byName.get('greets'))).toEqual([['greeting', '"Hello from R"']]);
      expect(byName.get('unknown')).toMatchObject({
        type: 'cell-failed',
        package: {ecosystem: 'cran', name: 'notapackageanywhere'}
      });
      expect(byName.get('installs')).toMatchObject({type: 'cell-failed'});
      expect(byName.get('mounts')).toMatchObject({type: 'cell-failed'});
      expect(readExports(byName.get('repos'))).toEqual([
        ['repos', `"${SANDBOX_ORIGIN}/typerion-webr/repo/"`]
      ]);
      expect(reported.map(([cellName, packages]) => [cellName, Object.keys(packages)])).toEqual([
        ['greets', ['glue']]
      ]);
      expect(costs).toEqual([['greets', ['glue'], true]]);
      // The editor draws the note under output it already holds, so the cost must come inside the run.
      expect(
        messages.flatMap(message =>
          RUN_BOUNDS.has(message.type) && 'name' in message && message.name === 'greets' ? [message.type] : []
        )
      ).toEqual(['cell-started', 'cell-package-cost', 'cell-finished']);
      const glue = reported[0]?.[1].glue;
      if (glue === undefined) {
        throw new Error("The run didn't report glue.");
      }
      const archive = await fetch(`${REPO_URL}glue_${glue.version}.tgz`).then(response =>
        response.arrayBuffer()
      );
      expect(glue.sha256).toBe(await computeSha256Hex(archive));
      // An earlier build's page reads `cell-packages` strictly, so it carries only what the lock pins.
      expect(Object.keys(glue)).toEqual(['version', 'sha256']);
      // glue imports only `methods`, which comes with R, so it needs nothing the lock pins.
      expect(
        messages.flatMap(message =>
          message.type === 'cell-package-needs' ? [[message.name, message.needs]] : []
        )
      ).toEqual([['greets', {glue: []}]]);

      const greets = readFixture('r-packages').filter(cell => cell.name === 'greets');
      const pinned = await runShared(
        greets.map(cell =>
          'language' in cell && cell.language === 'r'
            ? {...cell, packages: {glue: {version: glue.version, sha256: '0'.repeat(64)}}}
            : cell
        )
      );
      expect(pinned.results[0]).toMatchObject({
        type: 'cell-failed',
        package: {ecosystem: 'cran', name: 'glue'}
      });
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'keep an export with no plain-data form in R, live for R cells and refused by a TypeScript importer',
    async () => {
      const owner = `library(rsample)
library(ggplot2)
setClass("Gauge", representation(level = "numeric"))
#' @export
split <- initial_split(mtcars)
#' @export
fit <- lm(mpg ~ wt, mtcars)
#' @export
plot <- ggplot(mtcars, aes(wt, mpg))
#' @export
twice <- function(x) x * 2
#' @export
store <- new.env()
#' @export
gauge <- new("Gauge", level = 3)
#' @export
counter <- R6::R6Class("Counter", public = list(n = 2))$new()`;
      const {results} = await runShared([
        {name: 'owner', language: 'r', source: owner},
        {
          name: 'reader',
          language: 'r',
          source: `library(rsample)
#' @export
rows <- nrow(training(cell.owner::split)) + nrow(testing(cell.owner::split))
#' @export
kinds <- paste(class(cell.owner::fit)[1], class(cell.owner::plot)[1], cell.owner::twice(2),
  is.environment(cell.owner::store), cell.owner::gauge@level, cell.owner::counter$n)`
        },
        {
          name: 'typescript',
          javascript: "import {split} from 'cell:owner';\nexport const kind = typeof split;"
        }
      ]);
      expect(readExports(results.find(result => result.name === 'owner'))).toEqual([
        ['split', 'R initial_split'],
        ['fit', 'R lm'],
        ['plot', 'R ggplot2::ggplot'],
        ['twice', 'R function'],
        ['store', 'R environment'],
        ['gauge', 'R Gauge'],
        ['counter', 'R Counter']
      ]);
      expect(readExports(results.find(result => result.name === 'reader'))).toEqual([
        ['rows', '32'],
        ['kinds', '"lm ggplot2::ggplot 4 TRUE 3 2"']
      ]);
      expect(readFailure(results, 'typescript')).toContain("'split'");
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'say how to install a package another package asks for, and install one a cell loads by name',
    async () => {
      const engine = await runShared([
        {
          name: 'engine',
          language: 'r',
          source: `library(parsnip)
nearest_neighbor(mode = "classification") |> set_engine("kknn") |> fit_xy(iris[1:4], iris$Species)`
        }
      ]);
      expect(readFailure(engine.results, 'engine')).toContain(
        'kknn package to use this engine.\nPackages install here when a cell first uses one, as library(kknn), at the version the notebook pins and checked against its hash.'
      );
      const loaded = await runShared([
        {name: 'loaded', language: 'r', source: `#' @export\nloaded <- isNamespace(loadNamespace("kknn"))`}
      ]);
      expect(readExports(loaded.results.find(result => result.name === 'loaded'))).toEqual([
        ['loaded', 'true']
      ]);
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );
});

describe('R charts, with webR live from its CDN', () => {
  test(
    'plain R printing captures plots, metadata, and ordinary console output',
    async () => {
      const point =
        'ggplot(data.frame(Kind = 1:3, Value = c(3, 7, 5)), aes(Kind, Value)) + geom_point() + labs(title = "Plain R")';
      const sources = [
        [
          'explicit',
          `library(ggplot2)\np <- ${point}\nprevious_theme <- theme_get()\nprint(p)\nstopifnot(identical(theme_get(), previous_theme))`
        ],
        ['visible', `library(ggplot2)\n${point}`],
        ['loop', `library(ggplot2)\np <- ${point}\nfor (i in 1) print(p)`],
        ['function', `library(ggplot2)\nf <- function() { print(${point}); invisible(NULL) }\nf()`],
        ['base', 'plot(1:3, c(3, 7, 5), xlab = "Kind", ylab = "Value")\npoints(2, 7, col = "red")'],
        ['histogram', 'hist(c(1, 1, 2, 3), main = "Histogram")'],
        ['bars', 'barplot(c(A = 3, B = 7, C = 5), ylab = "Value")'],
        [
          'lattice',
          'lattice::xyplot(Value ~ Kind, data.frame(Kind = 1:3, Value = c(3, 7, 5)), main = "Plain R")'
        ],
        ['console', 'plot(1:3)\nprint(data.frame(value = 42))'],
        [
          'layered',
          `library(ggplot2)\np <- ${point} + geom_smooth(method = "lm", se = FALSE)\nbase::print(p)`
        ],
        ['sized', `library(ggplot2)\ndev.new(width = 7, height = 3)\n${point}`],
        ['closed', 'plot(1:3)\ndev.off()'],
        ['helper-after-plain', 'plot(1:3)\ntyperion::chart(plot(3:1))'],
        ['plain-after-helper', 'typerion::chart(plot(3:1))\nplot(1:3)'],
        ['helper', `library(ggplot2)\ntyperion::chart(${point})`],
        ['unprinted', `library(ggplot2)\np <- ${point}`],
        ['twice', 'plot(1:3)\nplot(3:1)'],
        ['two-prints', `library(ggplot2)\np <- ${point}\nprint(p)\nprint(p)`],
        ['table-after', 'plot(1:3)\ntyperion::table(data.frame(value = 42))'],
        ['table-before', 'typerion::table(data.frame(value = 42))\nplot(1:3)'],
        ['failed', 'plot(1:3)\nstop("drawing failed")'],
        ['after-failure', 'plot(1:3, main = "After failure")']
      ] as const;
      const {results, since} = await runShared(
        sources.map(([name, source]) => ({name, language: 'r', source}))
      );
      for (const name of [
        'explicit',
        'visible',
        'loop',
        'function',
        'base',
        'histogram',
        'bars',
        'lattice',
        'console',
        'after-failure',
        'layered',
        'sized'
      ]) {
        expect(readChart(results, name)).toContain('<text');
      }
      for (const name of ['explicit', 'visible', 'loop', 'function', 'lattice']) {
        expect(readMarks(readSvgDisplay(results, name)).map(mark => mark.lines)).toEqual([
          ['Kind: 1', 'Value: 3'],
          ['Kind: 2', 'Value: 7'],
          ['Kind: 3', 'Value: 5']
        ]);
      }
      expect(readChart(results, 'explicit')).toContain(CATEGORY_COLORS[0]);
      expect(readMarks(readSvgDisplay(results, 'explicit'))).toEqual(
        readMarks(readSvgDisplay(results, 'helper'))
      );
      expect(readChart(results, 'sized')).toContain('viewBox="0 0 504 216"');
      expect(readFailure(results, 'closed')).toContain('Leave it open, or use typerion::chart()');
      for (const name of ['helper-after-plain', 'plain-after-helper']) {
        expect(readFailure(results, name)).toContain('Put the second chart in its own cell.');
      }
      const unprinted = results.find(result => result.name === 'unprinted');
      expect(unprinted?.type).toBe('cell-finished');
      expect(unprinted && 'display' in unprinted ? unprinted.display : undefined).toBeUndefined();
      for (const name of ['twice', 'two-prints']) {
        expect(readFailure(results, name)).toContain('Put the second chart in its own cell.');
      }
      expect(readFailure(results, 'table-after')).toContain('Put the table in its own cell.');
      expect(readFailure(results, 'table-before')).toContain('Put the chart in its own cell.');
      expect(readFailure(results, 'failed')).toContain('drawing failed');
      expect(
        since().some(message => message.type === 'cell-log' && JSON.stringify(message).includes('42'))
      ).toBe(true);
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'ggplot rectangles expose authored waterfall and funnel rows at their drawn centers',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'waterfall',
          language: 'r',
          source: `library(ggplot2)
steps <- data.frame(Month = factor(c("Jan", "Feb"), levels = c("Jan", "Feb")),
  High = c(7, 5), Change = c(7, -2), Step = c("Start", "Fall"))
typerion::chart(ggplot(steps, aes(x = Month, ymin = High - Change, ymax = High, fill = Step)) +
  geom_rect(width = 0.9), pick = "x")`
        },
        {
          name: 'funnel',
          language: 'r',
          source: `library(ggplot2)
steps <- data.frame(Step = factor(c("All", "Dry"), levels = c("Dry", "All")), Days = c(365, 200))
typerion::chart(ggplot(steps, aes(y = Step, xmin = -Days / 2, xmax = Days / 2)) +
  geom_rect(height = 0.9) + scale_x_continuous(NULL, breaks = NULL) + labs(y = NULL), pick = "y")`
        }
      ]);
      expect(readMarks(readSvgDisplay(results, 'waterfall')).map(mark => mark.lines)).toEqual([
        ['Month: Jan', 'High: 7', 'Change: 7', 'Step: Start'],
        ['Month: Feb', 'High: 5', 'Change: -2', 'Step: Fall']
      ]);
      expect(await queryChartTable(runtime, 'waterfall')).toMatchObject({
        rows: [
          ['Jan', '7', '7', 'Start'],
          ['Feb', '5', '-2', 'Fall']
        ]
      });
      expect(readMarks(readSvgDisplay(results, 'funnel')).map(mark => mark.lines)).toEqual([
        ['Step: All', 'Days: 365'],
        ['Step: Dry', 'Days: 200']
      ]);
      expect(await queryChartTable(runtime, 'funnel')).toMatchObject({
        rows: [
          ['All', '365'],
          ['Dry', '200']
        ]
      });
      for (const name of ['waterfall', 'funnel']) {
        for (const mark of readMarks(readSvgDisplay(results, name))) {
          if (mark.box === undefined) {
            throw new Error('The rectangle lost its drawn bounds.');
          }
          expect(mark.x).toBeCloseTo((mark.box[0] + mark.box[2]) / 2);
          expect(mark.y).toBeCloseTo((mark.box[1] + mark.box[3]) / 2);
        }
      }
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'ggplot boxes publish their five drawn statistics instead of refusing backing data',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'boxes',
          language: 'r',
          source: `library(ggplot2)
data <- data.frame(Kind = rep(c("clear", "cloudy"), each = 10), High = c(1:9, 100, 11:19, 200))
typerion::chart(ggplot(data, aes(Kind, High)) + geom_boxplot() + labs(x = "Kind", y = "High (°C)"))`
        }
      ]);
      const display = readSvgDisplay(results, 'boxes');
      const marks = readMarks(display);
      expect(marks.map(mark => mark.lines)).toEqual([
        [
          'Kind: clear',
          'Max of High (°C): 9',
          'Q3 of High (°C): 7.8',
          'Median of High (°C): 5.5',
          'Q1 of High (°C): 3.2',
          'Min of High (°C): 1'
        ],
        [
          'Kind: cloudy',
          'Max of High (°C): 19',
          'Q3 of High (°C): 17.8',
          'Median of High (°C): 15.5',
          'Q1 of High (°C): 13.2',
          'Min of High (°C): 11'
        ]
      ]);
      expect(await queryChartTable(runtime, 'boxes')).toMatchObject({
        rows: [
          ['clear', '9', '7.75', '5.5', '3.25', '1'],
          ['cloudy', '19', '17.75', '15.5', '13.25', '11']
        ]
      });
      for (const mark of marks) {
        if (mark.box === undefined) {
          throw new Error('The box summary lost its drawn rectangle.');
        }
        expect(mark.x).toBeGreaterThan(mark.box[0]);
        expect(mark.x).toBeLessThan(mark.box[2]);
        expect(mark.y).toBeGreaterThan(mark.box[1]);
        expect(mark.y).toBeLessThan(mark.box[3]);
      }
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'ggplot violins publish one native span per group and panel rather than density samples',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'violins',
          language: 'r',
          source: `library(ggplot2)
data <- data.frame(Kind = rep(c("clear", "cloudy"), each = 9, times = 2),
  High = c(1:9, 11:19, 101:109, 111:119), Season = rep(c("cold", "warm"), each = 18))
typerion::chart(ggplot(data, aes(Kind, High)) + geom_violin(width = 0.6) +
  facet_wrap(~Season, scales = "free_y") + labs(x = "Kind", y = "High (°C)"))`
        }
      ]);
      const display = readSvgDisplay(results, 'violins');
      expect(readMarks(display).map(mark => mark.lines)).toEqual([
        ['Kind: clear', 'High (°C): 1 – 9', 'Season: cold'],
        ['Kind: cloudy', 'High (°C): 11 – 19', 'Season: cold'],
        ['Kind: clear', 'High (°C): 101 – 109', 'Season: warm'],
        ['Kind: cloudy', 'High (°C): 111 – 119', 'Season: warm']
      ]);
      expect(await queryChartTable(runtime, 'violins')).toMatchObject({
        rows: [
          ['clear', '1 – 9', 'cold'],
          ['cloudy', '11 – 19', 'cold'],
          ['clear', '101 – 109', 'warm'],
          ['cloudy', '111 – 119', 'warm']
        ]
      });
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'draw a base and a lattice plot as SVG whose words are text, named by their titles',
    async () => {
      const {results} = await runShared([
        {
          name: 'base',
          language: 'r',
          source: 'typerion::chart(plot(c(1, 3, 2), type = "l", main = "Rain"))\n'
        },
        {
          name: 'lattice',
          language: 'r',
          source:
            'typerion::chart(lattice::xyplot(c(5, 9, 7) ~ c(1, 2, 3), main = "Moons"), alt = "Moons by night")\n'
        }
      ]);

      expect(readChart(results, 'base')).toMatch(
        /^<svg role="graphics-document" aria-roledescription="visualization" aria-label="Rain" /
      );
      expect(readChart(results, 'base')).toMatch(/<text [^>]*>Rain<\/text>/);
      expect(readChart(results, 'lattice')).toContain('aria-label="Moons by night"');
      expect(readChart(results, 'lattice')).toMatch(/<text [^>]*>Moons<\/text>/);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'publish real base and lattice geometry with complete date and category rows',
    async () => {
      const {runtime, results} = await runShared([
        {
          name: 'dates',
          language: 'r',
          source:
            'typerion::chart(plot(as.Date(c("2025-05-28", "2025-05-29")), c(4, 7), xlab="Day", ylab="Rain", pch=19))'
        },
        {
          name: 'times',
          language: 'r',
          source:
            'typerion::chart(plot(as.POSIXct(c("2025-05-28 12:30:00", "2025-05-28 13:30:00"), tz="UTC"), c(1, 2), xlab="Time", ylab="Value"))'
        },
        {
          name: 'basebars',
          language: 'r',
          source: 'typerion::chart(barplot(c(3, 5), names.arg=c("A", "B"), xlab="Group", ylab="Value"))'
        },
        {
          name: 'bars',
          language: 'r',
          source: 'typerion::chart(lattice::barchart(c("A", "B") ~ c(3, 5), xlab="Value", ylab="Group"))'
        }
      ]);
      const dates = readSvgDisplay(results, 'dates');
      const dateMarks = readMarks(dates);
      expect(dateMarks).toHaveLength(2);
      expect(dateMarks[0].lines).toEqual(['Day: May 28, 2025', 'Rain: 4']);
      expect(dates.data).toMatchObject({rowCount: 2});
      const circles = [
        ...new DOMParser().parseFromString(dates.markup, 'image/svg+xml').querySelectorAll('circle')
      ];
      for (const mark of dateMarks) {
        const x = computeSvgCoordinate(mark.x);
        const y = computeSvgCoordinate(mark.y);
        expect(
          circles.some(
            circle => Number(circle.getAttribute('cx')) === x && Number(circle.getAttribute('cy')) === y
          )
        ).toBe(true);
      }
      expect(readMarks(readSvgDisplay(results, 'times'))[0].lines).toEqual([
        'Time: 2025-05-28 12:30',
        'Value: 1'
      ]);
      const baseBars = readSvgDisplay(results, 'basebars');
      const baseMarks = readMarks(baseBars);
      expect(baseMarks).toHaveLength(2);
      const rectangles = [
        ...new DOMParser().parseFromString(baseBars.markup, 'image/svg+xml').querySelectorAll('rect')
      ];
      for (const mark of baseMarks) {
        if (mark.box === undefined) {
          throw new Error('The native bar lost its drawn rectangle.');
        }
        const [left, top, right, bottom] = mark.box;
        const x = computeSvgCoordinate(left);
        const y = computeSvgCoordinate(top);
        const width = computeSvgCoordinate(right - left);
        const height = computeSvgCoordinate(bottom - top);
        expect(
          rectangles.some(
            rect =>
              Number(rect.getAttribute('x')) === x &&
              Number(rect.getAttribute('y')) === y &&
              Number(rect.getAttribute('width')) === width &&
              Number(rect.getAttribute('height')) === height
          )
        ).toBe(true);
      }
      expect(baseBars.data).toMatchObject({rowCount: 2});
      const bars = readSvgDisplay(results, 'bars');
      const barMarks = readMarks(bars);
      expect(barMarks).toHaveLength(2);
      expect(barMarks[0].box).toHaveLength(4);
      expect(barMarks[0].lines).toEqual(['Value: 3', 'Group: A']);
      expect(await queryChartTable(runtime, 'bars')).toMatchObject({
        rows: [
          ['3', 'A'],
          ['5', 'B']
        ]
      });
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'keep all native rows when mark caps are reached and clean up after a drawing error',
    async () => {
      const {results} = await runShared([
        {
          name: 'many',
          language: 'r',
          source: `typerion::chart(plot(seq_len(${MAX_CHART_MARKS + 1}), pch=19, xlab="X", ylab="Y"))`
        },
        {
          name: 'long',
          language: 'r',
          source: `typerion::chart(plot(1, 1, xlab=paste(rep("\\U0001F600", ${Math.floor(MAX_TEXT_LENGTH / 2)}), collapse=""), ylab="Value"))`
        },
        {
          name: 'failed',
          language: 'r',
          source: 'typerion::chart({ plot(1:2); stop("drawing failed") })'
        },
        {
          name: 'after',
          language: 'r',
          source:
            'typerion::chart(plot(as.Date(c("2025-05-28", "2025-05-29")), c(4, 7), xlab="Day", ylab="Rain"))'
        }
      ]);
      for (const name of ['many', 'long']) {
        const display = readSvgDisplay(results, name);
        expect(display.marks).toBeUndefined();
        expect(display).toMatchObject({marksError: expect.any(String)});
      }
      expect(readSvgDisplay(results, 'many').data?.rowCount).toBe(MAX_CHART_MARKS + 1);
      expect(readSvgDisplay(results, 'long').data?.rowCount).toBe(1);
      expect(readFailure(results, 'failed')).toContain('drawing failed');
      expect(readSvgDisplay(results, 'after').marks?.[0]?.lines[0]).toBe('Day: May 28, 2025');
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "a ggplot printed while a package masks print keeps its theme's colors and the page's",
    async () => {
      const point =
        'ggplot(mtcars, aes(wt, mpg, colour = factor(cyl))) + geom_point() + labs(title = "Weight")';
      const {results} = await runShared([
        {name: 'masks', language: 'r', source: 'library(ggplot2)\nlibrary(Matrix)'},
        {name: 'stock', language: 'r', source: point},
        {
          name: 'attached',
          language: 'r',
          source: `detach("package:Matrix")\nlibrary(Matrix)\nprint(${point})`
        },
        {name: 'own', language: 'r', source: `print(${point} + theme_light())`},
        {name: 'unmask', language: 'r', source: 'detach("package:Matrix")'}
      ]);
      expect(readChart(results, 'stock')).toMatch(/fill="currentColor"[^>]*>Weight</);
      expect(readChart(results, 'stock')).not.toContain('fill="#ffffff"');
      expect(readChart(results, 'attached')).toMatch(/fill="currentColor"[^>]*>Weight</);
      expect(readChart(results, 'own')).toMatch(/fill="#000000"[^>]*>Weight</);
      expect(readChart(results, 'own')).toContain('fill="#ffffff"');
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'ggplot and lattice theme defaults while preserving authored themes and colors',
    async () => {
      const point = 'ggplot(data.frame(day = 1:3, rain = c(3, 1, 4)), aes(day, rain)) + geom_point()';
      const {results} = await runShared([
        {name: 'gg', language: 'r', source: `library(ggplot2)\ntyperion::chart(${point})`},
        {
          name: 'own-theme',
          language: 'r',
          source: `library(ggplot2)\ntyperion::chart(${point} + theme_bw())`
        },
        {
          name: 'own-color',
          language: 'r',
          source: `library(ggplot2)
local({
  previous <- GeomPoint$default_aes
  on.exit(GeomPoint$default_aes <- previous)
  update_geom_defaults("point", aes(colour = "red"))
  typerion::chart(${point})
})`
        },
        {name: 'lattice', language: 'r', source: 'typerion::chart(lattice::barchart(c(a = 1, b = 2)))'},
        {
          name: 'lattice-author',
          language: 'r',
          source:
            'typerion::chart(lattice::barchart(c(a = 1, b = 2), par.settings = list(plot.polygon = list(col = "red"))))'
        }
      ]);
      const svg = readChart(results, 'gg');
      expect(svg).toContain(`fill="${CATEGORY_COLORS[0]}"`);
      expect(svg).toContain('fill="currentColor"');
      expect(svg).not.toContain('fill="#ffffff"');
      expect(svg).not.toContain('fill="#ebebeb"');
      expect(readChart(results, 'own-theme')).toContain('fill="#ffffff"');
      expect(readChart(results, 'own-theme')).toContain(`fill="${CATEGORY_COLORS[0]}"`);
      expect(readChart(results, 'own-color')).toContain('fill="#ff0000"');
      expect(readChart(results, 'own-color')).not.toContain(CATEGORY_COLORS[0]);
      expect(readChart(results, 'lattice')).toContain(CATEGORY_COLORS[0]);
      expect(readChart(results, 'lattice-author')).toContain('#ff0000');
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'publish Plotly widgets and their queryable rows',
    async () => {
      const packages = {
        plotly: {
          version: '4.12.1',
          sha256: '771184a397887c6336f1cb6c35e0f1e8e4c781e0eaad26413b8de7c27044d5da'
        }
      };
      const authoredInk = '#663399';
      const imports = 'library(plotly)\nlibrary(jsonlite)\n';
      const nativePaint = `
paint_field <- function(trace, field) {
  value <- if (field == "color") trace$marker$color else if (field == "markerOpacity") trace$marker$opacity else trace$opacity
  if (is.null(value)) "none" else paste(value, collapse = ",")
}
#' @export
nativeColors <- paste(vapply(widget$x$data, paint_field, character(1), "color"), collapse = "|")
#' @export
nativeMarkerOpacity <- paste(vapply(widget$x$data, paint_field, character(1), "markerOpacity"), collapse = "|")
#' @export
nativeTraceOpacity <- paste(vapply(widget$x$data, paint_field, character(1), "traceOpacity"), collapse = "|")
`;
      const {runtime, results} = await runShared([
        {
          name: 'pie',
          language: 'r',
          packages,
          source:
            imports +
            'typerion::chart(plot_ly(labels = c("A", "B"), values = c(2, 3), type = "pie"), alt = "Shares")\n'
        },
        {
          name: 'sankey',
          language: 'r',
          packages,
          source:
            imports +
            'typerion::chart(plot_ly(type = "sankey", node = list(label = c("A", "B", "C")), link = list(source = c(0, 1), target = c(1, 2), value = c(4, 7))))\n'
        },
        {
          name: 'scatter3d',
          language: 'r',
          packages,
          source:
            imports +
            'typerion::chart(plot_ly(x = c(1, 2), y = c(3, 4), z = c(5, 6), type = "scatter3d", mode = "markers"))\n'
        },
        {
          name: 'subplot',
          language: 'r',
          packages,
          source:
            imports +
            'typerion::chart(plot_ly(x = c(1, 2), y = c(3, 4), type = "scatter", mode = "markers", xaxis = "x2", yaxis = "y2") |> layout(xaxis2 = list(title = "Second X"), yaxis2 = list(title = "Second Y")))\n'
        },
        {
          name: 'scene2',
          language: 'r',
          packages,
          source:
            imports +
            'typerion::chart(plot_ly(x = c(1, 2), y = c(3, 4), z = c(5, 6), type = "scatter3d", mode = "markers", scene = "scene2") |> layout(scene2 = list(xaxis = list(title = "Scene X"), yaxis = list(title = "Scene Y"), zaxis = list(title = "Scene Z"))))\n'
        },
        {
          name: 'singleton',
          language: 'r',
          packages,
          source:
            imports + 'typerion::chart(plot_ly(x = I(11), y = I(23), type = "scatter", mode = "markers"))\n'
        },
        {
          name: 'groupedSingletons',
          language: 'r',
          packages,
          source:
            imports +
            `widget <- ggplotly(ggplot2::ggplot(data.frame(x=c(11,12), y=c(23,24), kind=c("A","B")), ggplot2::aes(x,y,colour=kind)) + ggplot2::geom_point())
typerion::chart(widget)`
        },
        {
          name: 'authoredDefaultHues',
          language: 'r',
          packages,
          source:
            imports +
            `widget <- ggplotly(ggplot2::ggplot(data.frame(x=c(1,2), y=c(3,4), kind=c("A","B")), ggplot2::aes(x,y,colour=kind)) + ggplot2::geom_point(alpha=0.4) + ggplot2::scale_colour_manual(values=c("#F8766D", "#00BFC4")))\n` +
            nativePaint +
            'typerion::chart(widget)'
        },
        {
          name: 'authored',
          language: 'r',
          packages,
          source:
            imports +
            `widget <- ggplotly(ggplot2::ggplot(data.frame(x=c(1,2), y=c(3,4)), ggplot2::aes(x,y)) + ggplot2::geom_point(colour=${writeRLiteral(authoredInk)}))\n` +
            nativePaint +
            'typerion::chart(widget)'
        },
        {
          name: 'authoredBlack',
          language: 'r',
          packages,
          source:
            imports +
            `widget <- ggplotly(ggplot2::ggplot(data.frame(x=c(1,2), y=c(3,4)), ggplot2::aes(x,y)) + ggplot2::geom_point(colour="black"))\n` +
            nativePaint +
            'typerion::chart(widget)'
        },
        {
          name: 'pickedPie',
          language: 'r',
          packages,
          source:
            imports +
            `
picked <- typerion::chart(plot_ly(labels = c("A", "B"), values = c(2, 3), type = "pie"), pick = "points")
stopifnot(is.data.frame(picked$rows), nrow(picked$rows) == 0,
  identical(names(picked$rows), c("Label", "Value")), is.character(picked$rows$Label),
  is.numeric(picked$rows$Value), !picked$is_picked)
#' @export
emptyRows <- nrow(picked$rows)
`
        },
        {
          name: 'pickedPoint',
          language: 'r',
          packages,
          source:
            imports +
            `
picked <- typerion::chart(plot_ly(x = c(1, 2), y = c(3, 4), type = "scatter", mode = "markers"), pick = "point")
stopifnot(!picked$is_picked, is.null(picked$row), is.null(picked$x), !any(picked$contains(c(1, 2))))
#' @export
initiallyPicked <- picked$is_picked
`
        },
        {
          name: 'mixedPoint',
          language: 'r',
          packages,
          source:
            imports +
            `
widget <- plot_ly()
widget <- add_trace(widget, x = c(1, 2), y = c(3, 4), type = "scatter", mode = "markers", name = "numbers")
widget <- add_trace(widget, x = c("A", "B"), y = c(5, 6), type = "scatter", mode = "markers", name = "letters")
picked <- typerion::chart(widget, pick = "point")
#' @export
cellType <- if (picked$is_picked) paste(typeof(picked$x), typeof(picked$row$x), picked$x) else "empty"
`
        },
        {
          name: 'failedPoint',
          language: 'r',
          packages,
          source:
            imports +
            `
typerion::chart(plot_ly(x = c(1, 2), y = c(3, 4), type = "scatter", mode = "markers"), pick = "point")
stop("after capture")
`
        }
      ]);

      expect(readExports(results.find(result => result.name === 'pickedPie'))).toContainEqual([
        'emptyRows',
        '0'
      ]);
      expect(readExports(results.find(result => result.name === 'pickedPoint'))).toContainEqual([
        'initiallyPicked',
        'false'
      ]);
      let binding = readMixedBinding(readPlotlyDisplay(results, 'mixedPoint'));
      binding = await moveMixedPoint(runtime, binding, 0, '"double double 1"');
      await moveMixedPoint(runtime, binding, 2, '"character character A"');
      expect(results.find(result => result.name === 'failedPoint')).toMatchObject({
        type: 'cell-failed',
        error: expect.stringContaining('after capture'),
        controls: [{kind: 'chartPick'}]
      });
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
            ['1', '3', '5'],
            ['2', '4', '6']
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
        await expectPlotlyRows(runtime, results, name, columns, rows);
      }
      for (const [name, points] of [
        ['singleton', [['11', '23']]],
        [
          'groupedSingletons',
          [
            ['11', '23'],
            ['12', '24']
          ]
        ]
      ] as const) {
        await expectPlotlyPoints(runtime, results, name, points);
      }
      expectPlotlyColors(results);
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );

  test(
    'show one chart a cell, as every language does',
    async () => {
      const {results} = await runShared([
        {name: 'twice', language: 'r', source: 'typerion::chart(plot(1:3))\ntyperion::chart(plot(3:1))\n'}
      ]);

      expect(readFailure(results, 'twice')).toBe(
        'Error: This cell already shows a chart. Put the second chart in its own cell.'
      );
    },
    WEBR_TEST_TIMEOUT_MS
  );
});

describe("R cells reading their notebook's files, with webR live from its CDN", () => {
  test(
    'read a listed file by its absolute /data path, name one the notebook lacks, refuse a write there, and relink a removed /data',
    async () => {
      const first = await runWithFiles([
        {
          name: 'rooted',
          language: 'r',
          source:
            "#' @export\nbefore <- list.files('/notebook/data')\n#' @export\npeak <- read.csv('/data/moons.csv')$peak[1]\n#' @export\nsame <- identical(read.csv('/data/moons.csv'), read.csv('data/moons.csv'))\n"
        },
        {
          name: 'rooted-again',
          language: 'r',
          source: "#' @export\npeak <- read.csv('/data/moons.csv')$peak[1]\n"
        },
        {name: 'lacking', language: 'r', source: "read.csv('/data/none.csv')\n"},
        {
          name: 'refused',
          language: 'r',
          source:
            "#' @export\nwritten <- tryCatch({ writeLines('a', '/data/new.csv'); 'allowed' }, warning = function(w) conditionMessage(w))\n"
        }
      ]);
      const removed = await runWithFiles([
        {name: 'removes', language: 'r', source: "stopifnot(file.remove('/data'))\n"}
      ]);
      const repaired = await runWithFiles([
        {
          name: 'again',
          language: 'r',
          source:
            "#' @export\npeak <- read.csv('/data/moons.csv')$peak[1]\n#' @export\nafter <- list.files('/notebook/data')\n#' @export\nkept <- paste(readLines('/notebook/data/moons.csv'), collapse = ',')\n"
        }
      ]);
      const byName = new Map([...first, ...removed].map(result => [result.name, result]));
      const before = readExports(byName.get('rooted'))[0]?.[1];

      expect(readExports(byName.get('rooted')).slice(1)).toEqual([
        ['peak', '500'],
        ['same', 'true']
      ]);
      expect(before).toContain('moons.csv');
      expect(readExports(byName.get('rooted-again'))).toEqual([['peak', '500']]);
      expect(readError(byName.get('lacking'))).toBe('This notebook has no file `data/none.csv`.');
      expect(readExports(byName.get('refused'))).toEqual([
        ['written', '"cannot open file \'/data/new.csv\': Permission denied"']
      ]);
      expect(byName.get('removes')?.type).toBe('cell-finished');
      expect(readExports(repaired[0])).toEqual([
        ['peak', '500'],
        ['after', before],
        ['kept', '"name,peak,Vega,500"']
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'leave a /data the author made in place, whether a link of their own or a folder, for every later cell',
    async () => {
      const reads = "#' @export\ntext <- paste(readLines('/data/moons.csv'), collapse = ',')\n";
      const linked = await runWithFiles([
        {
          name: 'links',
          language: 'r',
          source: [
            "dir.create('/tmp/mine', showWarnings = FALSE)",
            "writeLines('mine', '/tmp/mine/moons.csv')",
            "stopifnot(file.remove('/data'))",
            "stopifnot(file.symlink('/notebook/data/../../tmp/mine', '/data'))",
            ''
          ].join('\n')
        }
      ]);
      const throughLink = await runWithFiles([{name: 'reads', language: 'r', source: reads}]);
      const folder = await runWithFiles([
        {
          name: 'makes',
          language: 'r',
          source:
            "stopifnot(file.remove('/data'))\ndir.create('/data')\nwriteLines('folder', '/data/moons.csv')\n"
        }
      ]);
      const inFolder = await runWithFiles([{name: 'reads', language: 'r', source: reads}]);
      // The suite's later tests share this R, so its own /data comes back.
      const restored = await runWithFiles([
        {name: 'restores', language: 'r', source: "unlink('/data', recursive = TRUE)\n"}
      ]);

      expect([...linked, ...folder, ...restored].map(result => result.type)).toEqual([
        'cell-finished',
        'cell-finished',
        'cell-finished'
      ]);
      expect([throughLink[0], inFolder[0]].map(result => readExports(result))).toEqual([
        [['text', '"mine"']],
        [['text', '"folder"']]
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "read a listed file by either spelling from /notebook, write beside it, and refuse a write over it in R's words",
    async () => {
      const first = await runWithFiles([
        {
          name: 'reads',
          language: 'r',
          source:
            "#' @export\nplain <- read.csv('data/moons.csv')$peak[1]\n#' @export\ndotted <- read.csv('./data/moons.csv')$peak[1]\n#' @export\nwhere <- getwd()\n"
        },
        {
          name: 'refused',
          language: 'r',
          source:
            "#' @export\nwarned <- tryCatch(writeLines('x', 'data/moons.csv'), warning = function(w) conditionMessage(w))\n"
        },
        {name: 'overwrites', language: 'r', source: "writeLines('x', 'data/moons.csv')\n"},
        {
          name: 'shut',
          language: 'r',
          source: [
            'attempt <- function(action) tryCatch({ action; "allowed" }, warning = function(w) conditionMessage(w))',
            "#' @export",
            "created <- attempt(writeLines('a', 'data/new.csv'))",
            "#' @export",
            "deleted <- attempt(file.remove('data/moons.csv'))",
            "#' @export",
            "renamed <- attempt(file.rename('data/moons.csv', 'data/moved.csv'))",
            "writeLines('kept', '/notebook/out.csv')",
            ''
          ].join('\n')
        }
      ]);
      const rerun = await runWithFiles([
        {
          name: 'again',
          language: 'r',
          source:
            "#' @export\nout <- readLines('out.csv')\n#' @export\npeak <- read.csv('data/moons.csv')$peak[1]\n"
        }
      ]);
      const changed = await runWithFiles(
        [
          {
            name: 'changed',
            language: 'r',
            source:
              "#' @export\npeak <- read.csv('data/moons.csv')$peak[1]\n#' @export\ndeep <- read.csv('data/raw/deep.csv')$peak[1]\n"
          }
        ],
        'repinned'
      );
      const byName = new Map(first.map(result => [result.name, result]));

      expect(readExports(byName.get('reads'))).toEqual([
        ['plain', '500'],
        ['dotted', '500'],
        ['where', '"/notebook"']
      ]);
      expect(readExports(byName.get('refused'))).toEqual([
        ['warned', '"cannot open file \'data/moons.csv\': Permission denied"']
      ]);
      expect(readError(byName.get('overwrites'))).toBe('Error in file(con, "w"): cannot open the connection');
      expect(readExports(byName.get('shut'))).toEqual([
        ['created', '"cannot open file \'data/new.csv\': Permission denied"'],
        ['deleted', "\"cannot remove file 'data/moons.csv', reason 'Permission denied'\""],
        ['renamed', "\"cannot rename file 'data/moons.csv' to 'data/moved.csv', reason 'Permission denied'\""]
      ]);
      expect(readExports(rerun[0])).toEqual([
        ['out', '"kept"'],
        ['peak', '500']
      ]);
      expect(readExports(changed[0])).toEqual([
        ['peak', '700'],
        ['deep', '500']
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "fail a path built with paste0 with the sentence to name it, and pin base R's words for a missing file",
    async () => {
      const results = await runWithFiles([
        {name: 'built', language: 'r', source: "read.csv(paste0('data/', 'stars.csv'))\n"},
        {name: 'miscased', language: 'r', source: "read.csv(paste0('data/', 'Stars.csv'))\n"},
        {name: 'lacking', language: 'r', source: "read.csv('data/none.csv')\n"},
        {name: 'writes-missing', language: 'r', source: "writeLines('x', 'data/new/out.csv')\n"},
        {
          name: 'stale-path',
          language: 'r',
          source: [
            "writeLines('a', 'locked.csv')",
            "Sys.chmod('locked.csv', '0000')",
            '{',
            "  try(read.csv('data/none.csv'), silent = TRUE)",
            "  read.csv('locked.csv')",
            '}',
            ''
          ].join('\n')
        },
        {
          name: 'caught-before',
          language: 'r',
          source:
            "{\n  try(read.csv('data/none.csv'), silent = TRUE)\n  stop('cannot open the connection')\n}\n"
        },
        {
          name: 'words',
          language: 'r',
          source: [
            "#' @export",
            "warned <- tryCatch(file('data/none.csv', 'rt'), warning = function(w) conditionMessage(w))",
            "#' @export",
            "failed <- tryCatch(suppressWarnings(file('data/none.csv', 'rt')), error = function(e) conditionMessage(e))",
            ''
          ].join('\n')
        }
      ]);
      const byName = new Map(results.map(result => [result.name, result]));

      expect(['built', 'miscased', 'lacking'].map(name => [name, readError(byName.get(name))])).toEqual([
        ['built', BUILT_STARS],
        [
          'miscased',
          "This cell reads `data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`."
        ],
        ['lacking', 'This notebook has no file `data/none.csv`.']
      ]);
      expect(readError(byName.get('writes-missing'))).toBe(
        'Error in file(con, "w"): cannot open the connection'
      );
      expect(readError(byName.get('caught-before'))).toBe('Error: cannot open the connection');
      expect(readError(byName.get('stale-path'))).toBe(
        'Error in file(file, "rt"): cannot open the connection'
      );
      expect(readExports(byName.get('words'))).toEqual([
        ['warned', '"cannot open file \'data/none.csv\': No such file or directory"'],
        ['failed', '"cannot open the connection"']
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  // Downloads readr and data.table, with their dependencies, from webR's build of CRAN as well.
  test(
    "keep readr's and data.table's own words for a built path, and read a named file through each",
    async () => {
      const results = await runWithFiles([
        {
          name: 'readr-built',
          language: 'r',
          source: "library(readr)\nread_csv(paste0('data/', 'stars.csv'), show_col_types = FALSE)\n"
        },
        {
          name: 'readr-named',
          language: 'r',
          source:
            "library(readr)\n#' @export\npeak <- read_csv('data/moons.csv', show_col_types = FALSE)$peak[1]\n"
        },
        {
          name: 'table-built',
          language: 'r',
          source: "library(data.table)\nfread(paste0('data/', 'stars.csv'))\n"
        },
        {
          name: 'table-named',
          language: 'r',
          source: "library(data.table)\n#' @export\npeak <- fread('data/moons.csv')$peak[1]\n"
        }
      ]);
      const byName = new Map(results.map(result => [result.name, result]));

      expect(readError(byName.get('readr-built'))).toContain("'data/stars.csv' does not exist");
      expect(readError(byName.get('table-built'))).toContain("File 'data/stars.csv' does not exist");
      expect(readExports(byName.get('readr-named'))).toEqual([['peak', '500']]);
      expect(readExports(byName.get('table-named'))).toEqual([['peak', '500']]);
    },
    WEBR_PACKAGES_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/** @sideEffect Queries the runtime's published table. */
async function expectPlotlyRows(
  runtime: Runtime,
  results: readonly CellResult[],
  name: string,
  columns: readonly string[],
  rows: readonly (readonly string[])[]
): Promise<void> {
  const data = readPlotlyData(results, name);
  const result = readPlotlyDisplay(results, name);
  expect(result.plotlyVersion).toBe('2.25.2');
  expect(data.columns.map(column => column.name)).toEqual(columns);
  expect(data.rowCount).toBe(2);
  expect(await queryChartTable(runtime, name)).toMatchObject({rows, rowCount: 2});
}

/** @sideEffect Queries the runtime's published table. */
async function expectPlotlyPoints(
  runtime: Runtime,
  results: readonly CellResult[],
  name: string,
  points: readonly (readonly string[])[]
): Promise<void> {
  const columns = readPlotlyData(results, name).columns.map(column => column.name);
  const x = columns.indexOf('x');
  const y = columns.indexOf('y');
  expect(x).toBeGreaterThanOrEqual(0);
  expect(y).toBeGreaterThanOrEqual(0);
  const table = await queryChartTable(runtime, name);
  if (table === undefined) {
    throw new Error(`${name} did not return its Plotly table.`);
  }
  expect(table.rowCount).toBe(points.length);
  expect(table.rows.map(row => [row[x], row[y]])).toEqual(points);
}

function readPlotlyDisplay(results: readonly CellResult[], name: string) {
  const result = results.find(candidate => candidate.name === name);
  if (result?.type !== 'cell-finished' || result.display?.kind !== 'plotly') {
    throw new Error(`${name} did not draw its converted figure: ${JSON.stringify(result)}`);
  }
  return result.display;
}

function readPlotlyData(results: readonly CellResult[], name: string) {
  const result = results.find(candidate => candidate.name === name);
  if (
    result?.type !== 'cell-finished' ||
    result.display?.kind !== 'plotly' ||
    result.display.data === undefined
  ) {
    throw new Error(`${name} did not publish its Plotly table: ${JSON.stringify(result)}`);
  }
  return result.display.data;
}

/** @sideEffect Queries the runtime's published table. */
function queryChartTable(runtime: Runtime, name: string) {
  return runtime.host.queryTable(name, {
    search: '',
    filters: [],
    sorting: [],
    pageIndex: 0,
    pageSize: 10
  });
}

function expectPlotlyColors(results: readonly CellResult[]): void {
  for (const name of ['authoredDefaultHues', 'authored', 'authoredBlack']) {
    const result = results.find(candidate => candidate.name === name);
    const figure = JSON.parse(readPlotlyDisplay(results, name).figureJson) as {
      readonly data: readonly {
        readonly marker: {readonly color: string; readonly opacity?: number};
        readonly opacity?: number;
      }[];
    };
    const traces = figure.data;
    expect(readPlotlyData(results, name).rowCount).toBe(2);
    expect(readExports(result)).toEqual(
      expect.arrayContaining([
        ['nativeColors', JSON.stringify(traces.map(trace => trace.marker.color).join('|'))],
        [
          'nativeMarkerOpacity',
          JSON.stringify(traces.map(trace => trace.marker.opacity ?? 'none').join('|'))
        ],
        ['nativeTraceOpacity', JSON.stringify(traces.map(trace => trace.opacity ?? 'none').join('|'))]
      ])
    );
  }
}

/**
 * Runs `cells` in the suite's runtime with files, which replace the cells of the run before. The
 * `first` lock lists `data/stars.csv` and `data/moons.csv`. The `repinned` one pins `data/moons.csv`
 * to new bytes, and adds a nested `data/raw/deep.csv`.
 * @sideEffect Starts the runtime on first use, runs the cells, and waits for the run to finish.
 */
async function runWithFiles(
  cells: readonly RunCell[],
  lockName: LockName = 'first'
): Promise<readonly CellResult[]> {
  const versions = await Promise.all(
    [STARS_CSV, NEW_MOONS_CSV].map(async text => {
      const bytes = new TextEncoder().encode(text);
      return [await computeSha256Hex(bytes.slice().buffer), bytes] as const;
    })
  );
  const bytesBySha = new Map(versions);
  shared.withFiles ??= startRuntime(SANDBOX_ORIGIN, 'light', {
    readDataFile: sha256 => {
      const bytes = bytesBySha.get(sha256);
      if (bytes === undefined) {
        throw new Error(`The store has no file at ${sha256}.`);
      }
      return Promise.resolve<FileAnswer>({kind: 'file', bytes: bytes.slice()});
    }
  });
  const [[stars], [newMoons]] = versions;
  files.locks ??= {
    first: {'data/stars.csv': stars, 'data/moons.csv': stars},
    repinned: {'data/stars.csv': stars, 'data/moons.csv': newMoons, 'data/raw/deep.csv': stars}
  };
  const runtime = shared.withFiles;
  const from = runtime.messages.length;
  const runId = runtime.host.run(cells, new Map(), {files: files.locks[lockName]});
  await waitSince(runtime, from, message => message.type === 'run-finished' && message.runId === runId);
  return runtime.messages.slice(from).flatMap(message => readCellResult(message) ?? []);
}

/** @sideEffect Starts the suite's runtime on first use, which the suite's teardown removes. */
function readSharedRuntime(): Runtime {
  shared.runtime ??= startRuntime();
  return shared.runtime;
}

/**
 * Runs `cells` in the suite's runtime, which replace the cells of the run before.
 * @sideEffect Runs the cells, and waits for the run to finish.
 * @returns The run's results, and every message since it began.
 */
async function runShared(cells: readonly RunCell[]): Promise<{
  readonly runtime: Runtime;
  readonly from: number;
  readonly results: readonly CellResult[];
  readonly since: () => readonly RuntimeMessage[];
}> {
  const runtime = readSharedRuntime();
  const from = runtime.messages.length;
  const since = (): readonly RuntimeMessage[] => runtime.messages.slice(from);
  const runId = runtime.host.run(cells);
  await waitSince(runtime, from, message => message.type === 'run-finished' && message.runId === runId);
  return {runtime, from, results: since().flatMap(message => readCellResult(message) ?? []), since};
}

/** The first message since `from` that `checkIsWanted`, as it arrives. */
function waitSince(
  runtime: Runtime,
  from: number,
  checkIsWanted: (message: RuntimeMessage) => boolean
): Promise<RuntimeMessage> {
  const seen = new Set(runtime.messages.slice(0, from));
  return runtime.waitFor(message => !seen.has(message) && checkIsWanted(message));
}

function readExports(result: CellResult | undefined): readonly (readonly [string, string])[] {
  if (result?.type !== 'cell-finished') {
    throw new Error(`The cell didn't finish: ${JSON.stringify(result)}`);
  }
  return result.exports.map(entry => [entry.name, entry.preview]);
}

function readMarks(figure: {readonly marks?: readonly ChartMark[]}): readonly ChartMark[] {
  if (figure.marks === undefined) {
    throw new Error('The native figure did not publish its mark details.');
  }
  return figure.marks;
}

function computeSvgCoordinate(value: number): number {
  return Math.round(value * SVG_COORDINATE_SCALE) / SVG_COORDINATE_SCALE;
}

function readSvgDisplay(results: readonly CellResult[], name: string) {
  const result = results.find(candidate => candidate.name === name);
  if (result?.type !== 'cell-finished' || result.display?.kind !== 'svg') {
    throw new Error(`${name} did not draw its SVG: ${JSON.stringify(result)}`);
  }
  return result.display;
}

/** The SVG a cell's chart drew. */
function readChart(results: readonly CellResult[], cellName: string): string {
  return readSvgDisplay(results, cellName).markup;
}

function readFailure(results: readonly CellResult[], cellName: string): string | undefined {
  const result = results.find(candidate => candidate.name === cellName);
  return result?.type === 'cell-failed' ? result.error : undefined;
}

async function computeSha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

function readNames(messages: readonly RuntimeMessage[], cellName: string): readonly string[] {
  return messages.flatMap(message => {
    const result = readCellResult(message);
    return result?.name === cellName ? [result.type] : [];
  });
}

function readError(result: CellResult | undefined): string {
  if (result?.type !== 'cell-failed') {
    throw new Error(`The cell didn't fail: ${JSON.stringify(result)}`);
  }
  return result.error;
}

function readMixedBinding(display: ReturnType<typeof readPlotlyDisplay>) {
  if (display.pick === undefined) {
    throw new Error('The mixed Plotly chart lost its authored binding.');
  }
  return display.pick;
}

/** @sideEffect Moves an authored pick and waits for R's native row projection. */
async function moveMixedPoint(
  runtime: Runtime,
  binding: ReturnType<typeof readMixedBinding>,
  index: number,
  expected: string
): Promise<ReturnType<typeof readMixedBinding>> {
  const moved = runtime.waitFor(
    message =>
      message.type === 'cell-finished' &&
      message.name === 'mixedPoint' &&
      readExport(message, 'mixedPoint', 'cellType') === expected
  );
  runtime.host.setControl('mixedPoint', binding.controlId, {
    bindingId: binding.bindingId,
    pick: [{kind: 'point', point: {series: 0, index}}]
  });
  const result = readCellResult(await moved);
  if (result === undefined) {
    throw new Error('The mixed Plotly rerun did not finish.');
  }
  return readMixedBinding(readPlotlyDisplay([result], 'mixedPoint'));
}
