import {readFileSync} from 'node:fs';

import {describe, expect, it} from 'vite-plus/test';

import {BUILT_IN_MODULE_TYPES, listBuiltInExports} from '#/builtInModules.ts';
import {createCdnClient} from '#/cdnClient.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import type {FakeResponse} from '#/fakeFetch.fixture.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';
import {createTypeAcquisition} from '#/typeAcquisition.ts';

/*
 * Constants.
 */

const ROOT = '/modules';

const DECLARATIONS_PATH = `${ROOT}/built-in-modules.d.ts`;

const SOURCE_PATH = `${ROOT}/cell.tsx`;

const ESM_SH_RESPONSES = JSON.parse(
  readFileSync(new URL('../fixtures/esm-sh.responses.json', import.meta.url), 'utf8')
) as Readonly<Record<string, FakeResponse>>;

/*
 * Tests.
 */

describe('BUILT_IN_MODULE_TYPES', () => {
  it('infers signal values and accepts React nodes without admitting arbitrary objects', async () => {
    const acquisition = createTypeAcquisition(createCdnClient(createFakeFetch(ESM_SH_RESPONSES)));
    await acquisition.acquire(['react', 'react/jsx-runtime']);
    const paths = Object.fromEntries(
      [...acquisition.getPackages()].flatMap(([specifier, {typesPath}]) =>
        typesPath === undefined ? [] : [[specifier, [typesPath]]]
      )
    );
    const tsconfig = JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'es2022',
        module: 'esnext',
        moduleResolution: 'bundler',
        jsx: 'react-jsx',
        lib: ['es2023', 'dom', 'dom.iterable'],
        types: [],
        skipLibCheck: false,
        paths
      },
      include: ['built-in-modules.d.ts', 'cell.tsx']
    });
    const checker = await loadTsrsChecker(readFileSync(new URL('./vendor/tsrs/tsrs.wasm', import.meta.url)));
    const session = checker.startSession(ROOT, {
      ...Object.fromEntries(acquisition.getFiles()),
      [`${ROOT}/tsconfig.json`]: tsconfig
    });
    session.open(DECLARATIONS_PATH, BUILT_IN_MODULE_TYPES);
    session.open(
      SOURCE_PATH,
      [
        "import {signal} from 'typerion:signal';",
        "import {mount, useSignal} from 'typerion:react';",
        "import {date, datetime} from 'typerion:input';",
        "const day = date({value: '2026-11-03'});",
        'const calendar: Date & Readonly<{__typerionCalendarDate: true}> = day.get();',
        'day.set(new Date());',
        "const range = date({value: ['2026-11-03', '2026-11-04']});",
        'const calendarEnd: Date & Readonly<{__typerionCalendarDate: true}> = range.get()[1];',
        'range.set([new Date(), new Date()]);',
        '// @ts-expect-error A timestamp retains its clock even at midnight',
        "const notADay: Date & Readonly<{__typerionCalendarDate: true}> = datetime({value: '2026-11-03T00:00'}).get();",
        'const count: number = useSignal(signal(1));',
        "const state = useSignal(signal({label: 'Ready', count: 1}));",
        'const label: string = state.label;',
        "const choice: 'ready' | 'waiting' = useSignal<'ready' | 'waiting'>(signal('ready'));",
        'mount(<div>{count}</div>);',
        "mount(['ready', count, 1n, true, null, undefined]);",
        "mount(Promise.resolve('ready'));",
        '// @ts-expect-error Signal values retain their inferred type',
        'const wrong: string = useSignal(signal(1));',
        '// @ts-expect-error A hook needs a signal',
        'useSignal(1);',
        '// @ts-expect-error An arbitrary object is not a React node',
        "mount({label: 'not a node'});"
      ].join('\n')
    );
    const {diagnostics} = await session.check([DECLARATIONS_PATH, SOURCE_PATH]);
    session.dispose();
    expect(diagnostics.map(diagnostic => diagnostic.text)).toEqual([]);
  });
  it('discriminates schema-free specs, explicit schemas and Plot nodes with typed picks', async () => {
    const checker = await loadTsrsChecker(readFileSync(new URL('./vendor/tsrs/tsrs.wasm', import.meta.url)));
    const session = checker.startSession(ROOT, {
      [`${ROOT}/tsconfig.json`]: JSON.stringify({
        compilerOptions: {
          strict: true,
          target: 'es2022',
          module: 'esnext',
          moduleResolution: 'bundler',
          lib: ['es2023', 'dom'],
          skipLibCheck: true,
          types: []
        },
        include: ['built-in-modules.d.ts', 'cell.tsx']
      })
    });
    session.open(DECLARATIONS_PATH, BUILT_IN_MODULE_TYPES);
    session.open(
      SOURCE_PATH,
      `
import {chart, type ChartSpec, type Pick, type PickXY, type PointsPick, type PlotPickValue} from 'typerion:view';
import type {Signal} from 'typerion:signal';
const rows = [{day: 'Mon', rain: 3}];
const spec = {mark: 'bar', width: 400, height: 200, data: {values: rows},
  encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}} as const;
const shown: void = chart(spec);
declare const optionalSchema: {$schema?: string; mark: string; data: {values: typeof rows}};
chart(optionalSchema);
chart({mark: 'bar', data: {values: rows}, width: 640, height: 240});
declare const polyglotRows: readonly {group: string; x: number; y: number}[];
chart({title: 'Prediction', data: {values: polyglotRows}, mark: 'point',
  encoding: {x: {field: 'x', type: 'quantitative'}, y: {field: 'y', type: 'quantitative'}}});
declare const sqlRows: readonly Readonly<Record<string, unknown>>[];
chart({data: {values: sqlRows}, mark: 'bar',
  encoding: {x: {field: 'group', type: 'nominal'}, y: {field: 'count', type: 'quantitative'}}});
const categories: Signal<Pick<string>> = chart(spec, {pick: 'x'});
const quantities: Signal<Pick<number>> = chart(spec, {pick: 'y'});
const both: Signal<PickXY<string, number>> = chart(spec, {pick: 'xy'});
const points: Signal<PointsPick<{day: string; rain: number}>> = chart(spec, {pick: 'points'});
const point: {readonly row: {day: string; rain: number} | undefined; readonly x: string | undefined} = chart(spec, {pick: 'point'}).get();
const legend: Signal<Pick<string | number | Date>> = chart(spec, {pick: 'color'});
chart({mark: 'line', encoding: {}});
chart({layer: [], data: {values: rows}});
chart({concat: [], encoding: {}});
chart({hconcat: [], data: {}});
chart({vconcat: [], data: {}});
chart({facet: {}, spec: {}, data: {}});
chart({repeat: [], spec: {}, data: {}});
chart({spec: {}, encoding: {}});
chart({$schema: 'https://vega.github.io/schema/vega-lite/v5.json', mark: 'bar'});
chart({$schema: 'https://vega.github.io/schema/vega/v5.json', marks: []});
declare const html: HTMLElement;
declare const svg: SVGSVGElement;
const htmlShown: void = chart(html);
const svgShown: void = chart(svg);
const htmlPick: Signal<Pick<PlotPickValue>> = chart(html, {pick: 'x'});
const svgPick: Signal<PickXY<PlotPickValue, PlotPickValue>> = chart(svg, {pick: 'xy'});
const plotPoints: Signal<PointsPick<Readonly<Record<string, PlotPickValue>>>> = chart(svg, {pick: 'points'});
// @ts-expect-error DOM figures do not support Vega-Lite legend picks
chart(html, {pick: 'color'});
// @ts-expect-error DOM figures do not support Vega-Lite single-point picks
chart(svg, {pick: 'point'});
// @ts-expect-error DOM nodes are not specs
const nodeSpec: ChartSpec = svg;
// @ts-expect-error Specs are not DOM nodes
const specNode: HTMLElement | SVGSVGElement = spec;
// @ts-expect-error A chart needs a spec shape or node
chart({width: 400, height: 200});
// @ts-expect-error A mark alone has no data or encoding
chart({mark: 'bar'});
// @ts-expect-error Data alone has no drawing
chart({data: {values: rows}});
// @ts-expect-error An explicit schema must be a string
chart({$schema: 6, mark: 'bar', data: {}});
`
    );
    const {diagnostics} = await session.check([DECLARATIONS_PATH, SOURCE_PATH]);
    session.dispose();
    expect(diagnostics.map(diagnostic => diagnostic.text)).toEqual([]);
  });
});

describe('listBuiltInExports', () => {
  it('lists each value a module exports once, and no type', () => {
    const exports = listBuiltInExports();

    expect(exports['typerion:signal']).toEqual(['signal', 'computed', 'effect', 'untrack']);
    expect(exports['typerion:input']).toContain('slider');
    expect(exports['typerion:input']?.filter(name => name === 'slider')).toHaveLength(1);
    expect(exports['typerion:view']).toContain('INKS');
    expect(exports['typerion:react']).toEqual(['useSignal', 'mount']);
    expect(Object.values(exports).flat()).not.toContain('Signal');
  });
});
