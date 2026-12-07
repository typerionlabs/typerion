import type {PageRecorder} from '@typerionlabs/runtime/page-recorder';
import {expect, test} from 'vite-plus/test';

import {computePictureEligibility} from '#/record/pictureEligibility.ts';

/*
 * Constants.
 */

const SQL_NOTEBOOK: NonNullable<PageRecorder['pictureSource']> = {
  hasImports: false,
  cells: [
    {name: 'archive', language: 'data', source: 'disc_year\n2006\n2014\n2014'},
    {
      name: 'catalog',
      language: 'py',
      source: [
        'from cell.archive import rows as planets',
        'from typerion.input import slider',
        "since = slider(label='Since', min=1990, max=2025, value=2005, step=1)",
        'total = len(planets)',
        "__all__ = ['planets', 'since', 'total']"
      ].join('\n')
    },
    {
      name: 'by-year',
      language: 'sql',
      source:
        'select disc_year as year, count(*) as found from cell.catalog.planets where disc_year > $cell.catalog.since group by all order by year'
    },
    {
      name: 'chart',
      language: 'ts',
      source: [
        "import {chart} from 'typerion:view';",
        "import {since, total} from 'cell:catalog';",
        "import {rows} from 'cell:by-year';",
        'export const found = rows.reduce((sum, row) => sum + row.found, 0);',
        'export const percent = (100 * found / total).toFixed(1);',
        'chart({width: 640, height: 180, data: {values: rows}, mark: "bar", encoding: {x: {field: "year", type: "ordinal"}, y: {field: "found", type: "quantitative"}}});'
      ].join('\n')
    }
  ]
};

/*
 * Tests.
 */

for (const [language, source] of [
  [
    'py',
    'import matplotlib.pyplot as plt\nfigure, axes = plt.subplots(figsize=(5, 3))\naxes.set(title="Sales")\naxes.plot([1, 2], [3, 4])\nplt.show()'
  ],
  ['r', 'plot(c(1, 2), c(3, 4), main="A figure")'],
  ['r', 'library(ggplot2)\nd = data.frame(x=c(1,2), y=c(3,4))\nggplot(d, aes(x,y)) + geom_point()'],
  [
    'py',
    'import pandas as pd\nfrom io import StringIO\nsales = pd.read_csv(StringIO("x,y\\n1,2"))\ndef render():\n    return sales\nrender()'
  ],
  ['ts', 'import {slider} from "typerion:input"; export const value = slider({min:1,max:5,value:2});'],
  ['lua', 'local view = require("typerion.view")\nview.svg("<svg width=\\"10\\" height=\\"10\\"/>")'],
  [
    'ts',
    'import {svg} from "typerion:view"; const id = "daily"; svg(`<svg id="${id}" width="10" height="10"/>`);'
  ]
]) {
  test(`recorded literal inputs admit ${language} figures`, async () => {
    expect(
      await computePictureEligibility({cells: [{language: language!, source: source!}], hasImports: false})
    ).toEqual({isEligible: true});
  });
}

for (const [language, source, reason] of [
  ['py', 'from pyodide.http import pyfetch\nawait pyfetch("https://example.test/data")', 'live-data'],
  ['py', 'import pandas as pd\nvalues = pd.read_csv("data.csv")', 'live-data'],
  ['ts', 'const values = await fetch("https://example.test/data").then(r => r.json())', 'live-data'],
  ['r', 'values = read.csv(url("https://example.test/data"))', 'live-data'],
  ['r', 'values = read.csv("https://example.test/data.csv")', 'live-data'],
  ['r', 'values = jsonlite::fromJSON("https://example.test/data.json")', 'live-data'],
  ['r', 'curl::curl_download("https://example.test/data.csv", "data.csv")', 'live-data'],
  ['py', 'import numpy as np\nvalues = np.random.normal(size=10)', 'unverified-execution'],
  ['py', 'values = list(set(["east", "west"]))', 'unverified-execution'],
  ['py', 'values = list({"east", "west"})', 'unverified-execution'],
  ['py', 'values = {value for value in ["east", "west"]}', 'unverified-execution'],
  ['py', 'import numpy as np\nvalues = np.ｒａｎｄｏｍ.ｒａｎｄ(3)', 'unverified-execution'],
  ['py', 'values = sorted(["east", "west"], key=hash)', 'unverified-execution'],
  ['py', 'values = list(map(id, ["east", "west"]))', 'unverified-execution'],
  ['py', 'from datetime import date as today\nvalues = today.today()', 'unverified-execution'],
  ['r', 'values = rchisq(10, 3)', 'unverified-execution'],
  ['r', 'values = Sys.time()', 'unverified-execution'],
  ['ts', 'export const value = navigator.hardwareConcurrency', 'unverified-execution'],
  ['ts', 'const values = computeCurrentReadings()', 'unverified-execution'],
  ['lua', 'local view = require("socket")\nview.svg("<svg/>")', 'unverified-execution'],
  ['lua', 'local view = require("cell." .. name)\nview.svg("<svg/>")', 'unverified-execution'],
  ['lua', '(load "\\114eturn math.\\114\\97\\110\\100\\111\\109()")()', 'unverified-execution'],
  ['lua', 'local invoke = load; invoke "return 1"()', 'unverified-execution']
]) {
  test(`${language} effect keeps pending: ${source}`, async () => {
    expect(
      await computePictureEligibility({cells: [{language: language!, source: source!}], hasImports: false})
    ).toEqual({isEligible: false, reason});
  });
}

/** A Lua library cell whose functions a Lua figure below calls. */
const LUA_TRACER = [
  'local M = {}',
  'local sqrt, floor = math.sqrt, math.floor',
  'local function shade(x) return floor(sqrt(x) * 255) end',
  'function M.row(width)',
  '  local out = {}',
  '  for x = 1, width do out[x] = shade(x / width) end',
  '  return string.char(table.unpack(out))',
  'end',
  'return M'
].join('\n');

const LUA_FIGURE = [
  'local tracer = require("cell.tracer")',
  'local view = require("typerion.view")',
  'local rows = {}',
  'for y = 1, 4 do rows[y] = tracer.row(8) end',
  'local pixels = table.concat(rows)',
  'view.svg("<svg width=\\"" .. #pixels .. "\\"/>")'
].join('\n');

for (const source of [
  'local function square(x) return x * x end\nlocal value = square(3)',
  'local M = {}\nfunction M.square(x) return x * x end\nlocal value = M.square(3)',
  'local square = function(x) return x * x end\nlocal value = square(3)',
  'local row = {}\ntable.move({1, 2, 3}, 1, 3, 1, row)\nlocal text = string.char(table.unpack(row))',
  'local line = string.rep("-", 4) .. ("ab"):rep(2) .. string.sub("abc", 2)',
  'local value = math.fmod(5, 2) + math.atan(1, 2) + utf8.len("été")',
  'local move = table.move\nlocal copy = move({1}, 1, 1, 1, {})',
  'local value = require("typerion.value")\nlocal bytes = value.bytes(string.char(0, 255))'
]) {
  test(`deterministic Lua is admitted: ${source}`, async () => {
    expect(await computePictureEligibility({cells: [{language: 'lua', source}], hasImports: false})).toEqual({
      isEligible: true
    });
  });
}

for (const source of [
  'local function stamp() return os.clock() end\nlocal value = stamp()',
  'local function jitter() return math.random() end\nlocal value = jitter()',
  'local values = {3, 1, 2}\ntable.sort(values)',
  'local label = string.format("%p", {})',
  'local label = ("%p"):format({})',
  'local label = tostring({})',
  'local keys = {}\nfor key in pairs({a = 1, b = 2}) do keys[#keys + 1] = key end',
  'local keys = {}\nfor key in next, {a = 1, b = 2} do keys[#keys + 1] = key end',
  'local m = math\nlocal value = m.floor(1.5)',
  'local value = math["ran" .. "dom"]',
  'local format = string.format\nlocal label = format("%s", "x")',
  'local value = collectgarbage("count")',
  'local value = undefinedHelper(3)'
]) {
  test(`uncertain Lua keeps pending: ${source}`, async () => {
    expect(await computePictureEligibility({cells: [{language: 'lua', source}], hasImports: false})).toEqual({
      isEligible: false,
      reason: 'unverified-execution'
    });
  });
}

test("a Lua figure admits the functions of the cell it imports only while that cell's code is certain", async () => {
  const notebook = (tracer: string): NonNullable<PageRecorder['pictureSource']> => ({
    hasImports: false,
    cells: [
      {name: 'tracer', language: 'lua', source: tracer},
      {name: 'figure', language: 'lua', source: LUA_FIGURE}
    ]
  });
  const target = {cellName: 'figure', drawingKind: 'svg'};

  expect(await computePictureEligibility(notebook(LUA_TRACER), target)).toEqual({isEligible: true});
  expect(
    await computePictureEligibility(
      notebook(LUA_TRACER.replace('floor(sqrt(x) * 255)', 'floor(os.clock() * 255)')),
      target
    )
  ).toEqual({isEligible: false, reason: 'unverified-execution'});
  expect(
    await computePictureEligibility(
      {hasImports: false, cells: [{name: 'figure', language: 'lua', source: LUA_FIGURE}]},
      target
    )
  ).toEqual({isEligible: false, reason: 'unverified-execution'});
});

test('a TypeScript cell that draws pixels it made on a canvas it made is admitted', async () => {
  const source = [
    "import {canvas} from 'typerion:view';",
    'const rgba = new Uint8ClampedArray(16).fill(255);',
    'const picture = new OffscreenCanvas(2, 2);',
    "picture.getContext('2d')?.putImageData(new ImageData(rgba, 2, 2), 0, 0);",
    'canvas(({context}) => {',
    '  for (let x = 0; x < 2; x++) {',
    '    context.drawImage(picture, x, 0);',
    '  }',
    '});'
  ].join('\n');
  expect(await computePictureEligibility({cells: [{language: 'ts', source}], hasImports: false})).toEqual({
    isEligible: true
  });
});

for (const [source, reason] of [
  [
    "import {canvas} from 'typerion:view';\nconst photo = new Image();\nphoto.src = '/photo.png';\ncanvas(({context}) => context.drawImage(photo, 0, 0));",
    'unverified-execution'
  ],
  [
    "import {canvas} from 'typerion:view';\nconst photo = await createImageBitmap(await (await fetch('https://example.test/photo.png')).blob());\ncanvas(({context}) => context.drawImage(photo, 0, 0));",
    'live-data'
  ],
  [
    'const picture = new OffscreenCanvas(2, 2);\nexport const link = picture.convertToBlob();',
    'unverified-execution'
  ]
]) {
  test(`a canvas fed from outside the cell keeps pending: ${source}`, async () => {
    expect(await computePictureEligibility({cells: [{language: 'ts', source}], hasImports: false})).toEqual({
      isEligible: false,
      reason
    });
  });
}

test('an effect in an upstream cell refuses every picture, including a literal chart downstream', async () => {
  expect(
    await computePictureEligibility({
      cells: [
        {language: 'py', source: 'import random\nvalue=random.random()'},
        {language: 'r', source: 'plot(1,2)'}
      ],
      hasImports: false
    })
  ).toEqual({isEligible: false, reason: 'unverified-execution'});
  expect(
    (await computePictureEligibility({cells: [{language: 'r', source: 'plot(1,2)'}], hasImports: true}))
      .isEligible
  ).toBe(false);
  expect((await computePictureEligibility(undefined)).isEligible).toBe(false);
});

test('an R analysis admits each figure from its own cell and the cells it imports', async () => {
  const analysis: NonNullable<PageRecorder['pictureSource']> = {
    hasImports: false,
    cells: [
      {name: 'setup', language: 'r', source: 'library(tidyverse)\ntheme_set(theme_light())'},
      {name: 'penguins', language: 'data', source: 'species,bill\nAdelie,39.1'},
      {
        name: 'tidy',
        language: 'r',
        source:
          'penguins <- cell.penguins::rows\n#\' @export\nlong <- penguins %>% pivot_longer(bill, names_to = "metric")'
      },
      {
        name: 'histogram',
        language: 'r',
        source:
          'long <- cell.tidy::long\nlong %>% ggplot(aes(value, fill = species)) + geom_histogram(bins = 20) + facet_wrap(~ metric)'
      },
      {name: 'sampled', language: 'r', source: 'tibble(x = rnorm(10)) %>% ggplot(aes(x)) + geom_density()'}
    ]
  };
  expect(await computePictureEligibility(analysis, {cellName: 'histogram', drawingKind: 'svg'})).toEqual({
    isEligible: true
  });
  expect(await computePictureEligibility(analysis, {cellName: 'sampled', drawingKind: 'svg'})).toEqual({
    isEligible: false,
    reason: 'unverified-execution'
  });
});

test('a figure fed by a cell that reads live data keeps pending', async () => {
  expect(
    await computePictureEligibility(
      {
        hasImports: false,
        cells: [
          {
            name: 'load',
            language: 'py',
            source: 'import pandas as pd\nsales = pd.read_csv("https://example.test/sales.csv")'
          },
          {
            name: 'plot',
            language: 'py',
            source: 'from cell.load import sales\nimport seaborn as sns\nsns.histplot(sales)'
          }
        ]
      },
      {cellName: 'plot', drawingKind: 'svg'}
    )
  ).toEqual({isEligible: false, reason: 'live-data'});
});

test('a saved data → Python slider → SQL → TypeScript chart admits a picture', async () => {
  expect(await computePictureEligibility(SQL_NOTEBOOK)).toEqual({isEligible: true});
});

for (const query of [
  'SELECT count(*) FROM cell.archive WHERE disc_year > $cell.catalog.since;',
  "select count(*) from cell.archive where 'now() random()' <> 'clock'",
  'select count(*) from cell.archive /* random() */ -- now()\n',
  'select count(*) from cell.archive a join cell.catalog.planets p on a.disc_year = p.disc_year',
  'select sum(found) from cell.by_year'
]) {
  test(`saved deterministic SQL is admitted: ${query}`, async () => {
    expect(
      await computePictureEligibility(
        {
          ...SQL_NOTEBOOK,
          cells: [...SQL_NOTEBOOK.cells, {name: 'again', language: 'sql', source: query}]
        },
        {cellName: 'again', drawingKind: 'vega-lite'}
      )
    ).toEqual({isEligible: true});
  });
}

for (const query of [
  'select random() from cell.archive',
  'SELECT RaNdOm() FROM cell.archive',
  'select now() from cell.archive',
  'select current_timestamp from cell.archive',
  'select current_date from cell.archive',
  'select uuid() from cell.archive',
  "select nextval('sequence') from cell.archive",
  'select "random"() from cell.archive',
  'select * from cell.archive using sample 1',
  'select * from cell.archive tablesample reservoir(1 rows)',
  'select * from cell.archive; select random()',
  'select * from missing_table',
  'select * from cell.missing',
  'select * from cell.archive where disc_year > $cell.missing.value',
  "select * from 'https://example.test/planets.csv'",
  "select * from cell.archive, 'https://example.test/planets.csv'",
  "select * from cell.archive a join cell.catalog.planets p on a.disc_year = p.disc_year, 'https://example.test/planets.csv'",
  "select cast('now' as timestamp) from cell.archive",
  "select 'today'::date from cell.archive",
  'select * from cell.chart.rows',
  "select * from query('select random()')"
]) {
  test(`uncertain SQL keeps the chart pending: ${query}`, async () => {
    expect(
      await computePictureEligibility(
        {
          ...SQL_NOTEBOOK,
          cells: SQL_NOTEBOOK.cells.map(cell => (cell.language === 'sql' ? {...cell, source: query} : cell))
        },
        {cellName: 'chart', drawingKind: 'vega-lite'}
      )
    ).toEqual({isEligible: false, reason: 'unverified-execution'});
  });
}

test('SQL over a network-fed upstream table keeps the chart pending', async () => {
  expect(
    await computePictureEligibility({
      ...SQL_NOTEBOOK,
      cells: SQL_NOTEBOOK.cells.map(cell =>
        cell.name === 'catalog'
          ? {
              ...cell,
              source:
                'from pyodide.http import pyfetch\nplanets = await pyfetch("https://example.test/planets")'
            }
          : cell
      )
    })
  ).toEqual({isEligible: false, reason: 'live-data'});
});

test('SQL table readers keep the chart pending', async () => {
  expect(
    await computePictureEligibility({
      ...SQL_NOTEBOOK,
      cells: SQL_NOTEBOOK.cells.map(cell =>
        cell.language === 'sql'
          ? {...cell, source: "select * from read_csv_auto('https://example.test/planets.csv')"}
          : cell
      )
    })
  ).toEqual({isEligible: false, reason: 'live-data'});
});

test('SQL-fed chart admission follows its inputs, not unrelated code', async () => {
  expect(
    await computePictureEligibility(
      {
        ...SQL_NOTEBOOK,
        cells: [
          ...SQL_NOTEBOOK.cells,
          {name: 'unrelated', language: 'ts', source: 'export const clock = Date.now();'}
        ]
      },
      {cellName: 'chart', drawingKind: 'vega-lite'}
    )
  ).toEqual({isEligible: true});
});

test('a non-SQL declarative chart retains its independent proof beside uncertain SQL', async () => {
  expect(
    await computePictureEligibility(
      {
        ...SQL_NOTEBOOK,
        cells: [
          ...SQL_NOTEBOOK.cells,
          {name: 'uncertain', language: 'sql', source: 'select random()'},
          {
            name: 'independent',
            language: 'ts',
            source: "import type {Row} from 'cell:uncertain';\nchart(makeSpec());"
          }
        ]
      },
      {cellName: 'independent', drawingKind: 'vega-lite'}
    )
  ).toEqual({isEligible: true});
});
