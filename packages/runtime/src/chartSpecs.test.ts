import {afterAll, expect, test} from 'vite-plus/test';

import {disposers, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import {VEGA_LITE_SCHEMA} from '#/sandbox/figures.ts';

/*
 * Constants.
 */

const SPEC = {
  data: {
    values: [
      {day: 'Mon', rain: 3},
      {day: 'Tue', rain: 1.25}
    ]
  },
  mark: 'bar',
  width: 400,
  height: 200,
  encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}
};
const R_SPEC = `list(data = list(values = list(list(day = "Mon", rain = 3), list(day = "Tue", rain = 1.25))),
  mark = "bar", width = 400, height = 200,
  encoding = list(x = list(field = "day", type = "nominal"), y = list(field = "rain", type = "quantitative")))`;
const LANGUAGE_START_MS = 180_000;

/*
 * Tests.
 */

afterAll(() => {
  for (const dispose of disposers) {
    dispose();
  }
});

test(
  'schema-free TypeScript, Python dicts and R lists publish the explicit pinned spec and backing',
  async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'typescript',
        javascript: `import {chart} from 'typerion:view'; chart(${JSON.stringify(SPEC)});`
      },
      {
        name: 'explicit',
        javascript: `import {chart} from 'typerion:view'; chart(${JSON.stringify({...SPEC, $schema: VEGA_LITE_SCHEMA})});`
      },
      {
        name: 'python',
        language: 'python',
        source: `from typerion.view import chart\nspec = ${JSON.stringify(SPEC)}\nchart(spec)\nassert '$schema' not in spec`
      },
      {
        name: 'pythonExplicit',
        language: 'python',
        source: `from typerion.view import chart\nchart(${JSON.stringify({...SPEC, $schema: VEGA_LITE_SCHEMA})})`
      },
      {
        name: 'r',
        language: 'r',
        source: `spec <- ${R_SPEC}\ntyperion::chart(spec)\nstopifnot(is.null(spec[["$schema"]]))`
      },
      {
        name: 'rExplicit',
        language: 'r',
        source: `spec <- ${R_SPEC}\nspec[["$schema"]] <- "${VEGA_LITE_SCHEMA}"\ntyperion::chart(spec)`
      },
      {
        name: 'pythonOlder',
        language: 'python',
        source: `from typerion.view import chart\nchart(${JSON.stringify({...SPEC, $schema: 'https://vega.github.io/schema/vega-lite/v5.json'})})`
      },
      {
        name: 'rOlder',
        language: 'r',
        source: `spec <- ${R_SPEC}\nspec[["$schema"]] <- "https://vega.github.io/schema/vega-lite/v5.json"\ntyperion::chart(spec)`
      }
    ]);
    for (const name of ['typescript', 'explicit', 'python', 'pythonExplicit', 'r', 'rExplicit']) {
      const result = runtime.messages.find(
        message => message.type === 'cell-finished' && message.name === name
      );
      if (result?.type !== 'cell-finished' || result.display?.kind !== 'vega-lite') {
        throw new Error(
          `${name}: ${JSON.stringify(runtime.messages.filter(message => 'name' in message && message.name === name))}`
        );
      }
      expect(JSON.parse(result.display.specJson), name).toEqual({...SPEC, $schema: VEGA_LITE_SCHEMA});
      expect(result.display.data?.rowCount, name).toBe(2);
      expect(
        await runtime.host.queryTable(name, {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 10
        })
      ).toMatchObject({
        rows: [
          ['Mon', '3'],
          ['Tue', '1.25']
        ],
        rowCount: 2
      });
    }
    expect(
      runtime.messages.find(message => message.type === 'cell-failed' && message.name === 'pythonOlder')
    ).toMatchObject({
      error: expect.stringContaining('chart supports a Matplotlib or Plotly Figure, or an Altair chart.')
    });
    expect(
      runtime.messages.find(message => message.type === 'cell-failed' && message.name === 'rOlder')
    ).toMatchObject({error: expect.stringContaining('chart takes a plot:')});
  },
  LANGUAGE_START_MS
);
