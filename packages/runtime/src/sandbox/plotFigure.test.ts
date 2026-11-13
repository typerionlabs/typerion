import {describe, expect, test} from 'vite-plus/test';

import {createBarFigure, createDotFigure} from '#/sandbox/plotFigure.fixture.ts';
import {checkIsPlotFigure, readPlotFigure, readPlotPick} from '#/sandbox/plotFigure.ts';
import {MAX_CHART_MARKS, MAX_MARKS_TEXT_LENGTH, MAX_PICK_BANDS} from '#/schemas/limits.ts';
import {CATEGORY_COLORS} from '#/theme.ts';

/*
 * Constants.
 */

const CHART_FONT = "'Typerion Sans', sans-serif";

const HIGHS = [
  {high: 2, rain: 1},
  {high: 9, rain: 8}
] as const;

const KINDS = [
  {kind: 'clear', days: 25},
  {kind: 'wet', days: 165}
] as const;

/*
 * Tests.
 */

describe('checkIsPlotFigure', () => {
  test('knows a Plot figure by its scales, and a spec or a bare element as none', () => {
    expect(checkIsPlotFigure(createDotFigure(HIGHS))).toBe(true);
    expect(checkIsPlotFigure(document.createElement('div'))).toBe(false);
    expect(checkIsPlotFigure({$schema: 'vega-lite', scale: () => undefined})).toBe(false);
  });
});

describe('readPlotFigure', () => {
  test("reads each dot's row from the figure's scales, by its axes' labels", () => {
    const plot = readPlotFigure(createDotFigure(HIGHS), CHART_FONT);

    expect(plot.rows).toEqual([
      {High: 2, Rain: 1},
      {High: 9, Rain: 8}
    ]);
    expect(plot.marks?.map(({lines}) => lines)).toEqual([
      ['High: 2', 'Rain: 1'],
      ['High: 9', 'Rain: 8']
    ]);
    expect(plot.marks?.[0]).toMatchObject({x: 156, y: expect.closeTo(335)});
  });

  test('says a dot drawn a hair past zero as 0, never -0', () => {
    const plot = readPlotFigure(createDotFigure([{high: 0, rain: 0}]), CHART_FONT);

    expect(Object.is(plot.rows[0]?.Rain, 0)).toBe(true);
    expect(plot.marks?.[0]?.lines).toEqual(['High: 0', 'Rain: 0']);
  });

  test("names the chart by its axes, in the chart font, with a lone series in the page's first color", () => {
    const plot = readPlotFigure(createDotFigure(HIGHS), CHART_FONT);
    const svg = new DOMParser().parseFromString(plot.markup, 'image/svg+xml').documentElement;

    expect(svg.getAttribute('aria-label')).toBe('Chart of Rain by High');
    expect(svg.getAttribute('font-family')).toBe(CHART_FONT);
    expect(svg.querySelector('g[aria-label="dot"]')?.getAttribute('fill')).toBe(CATEGORY_COLORS[0]);
  });

  test("says a titled bar by its title's lines, over its whole box", () => {
    const plot = readPlotFigure(createBarFigure(KINDS), CHART_FONT);

    expect(plot.rows).toEqual([
      {Kind: 'clear', Days: 25},
      {Kind: 'wet', Days: 165}
    ]);
    expect(plot.marks?.[1]?.lines).toEqual(['Kind: wet', 'Days: 165']);
    const box = plot.marks?.[1]?.box;
    expect(box?.[2]).toBeGreaterThan(box?.[0] ?? Infinity);
    expect(box?.[3]).toBeGreaterThan(box?.[1] ?? Infinity);
  });

  test('carries every mark while their text fits, and none with the reason once it passes the total', () => {
    const kindLength = 900;
    const overCount = Math.ceil(MAX_MARKS_TEXT_LENGTH / kindLength) + 1;
    const kinds = Array.from({length: overCount}, (_, index) => ({
      kind: String(index).padEnd(kindLength, 'a'),
      days: 1
    }));

    const under = readPlotFigure(createBarFigure(kinds.slice(0, 2)), CHART_FONT);
    const over = readPlotFigure(createBarFigure(kinds), CHART_FONT);

    expect(under.marks).toHaveLength(2);
    expect(under.marksError).toBeUndefined();
    expect(over.marks).toBeUndefined();
    expect(over.marksError).toBe(
      "This chart's details can't be shown: its marks hold more than 2 MB of text."
    );
    expect(over.rows).toHaveLength(overCount);
  });

  test('keeps the marks a chart may carry, each saying the row of its place', () => {
    const rows = Array.from({length: MAX_CHART_MARKS + 1}, (_, index) => ({high: index % 10, rain: 1}));

    const plot = readPlotFigure(createDotFigure(rows), CHART_FONT);

    expect(plot.marks).toHaveLength(MAX_CHART_MARKS);
    expect(plot.rows).toHaveLength(MAX_CHART_MARKS);
  });
});

describe('readPlotPick', () => {
  test("maps a pick along both axes to the figure's own scales, named by their labels", () => {
    const {map, axes} = readPlotPick(createDotFigure(HIGHS), ['x', 'y']);

    expect(map).toEqual({
      box: {left: 40, top: 20, width: 580, height: 350},
      x: {kind: 'continuous', domain: [0, 10], range: [40, 620], scale: 'linear'},
      y: {kind: 'continuous', domain: [0, 10], range: [370, 20], scale: 'linear'}
    });
    expect(axes).toEqual([
      {channel: 'x', kind: 'number', title: 'High', extent: [0, 10]},
      {channel: 'y', kind: 'number', title: 'Rain', extent: [0, 10]}
    ]);
  });

  test("maps a band scale's categories to their bands", () => {
    const {map, axes} = readPlotPick(createBarFigure(KINDS), ['x']);

    expect(map.x?.kind === 'bands' && map.x.bands.map(({category}) => category)).toEqual(['clear', 'wet']);
    expect(axes).toEqual([
      {channel: 'x', kind: 'category', title: 'x', categories: ['clear', 'wet'], isOrdered: false}
    ]);
  });

  test('refuses a band axis with more categories than a reader can pick from', () => {
    const figure = createBarFigure(KINDS);
    const scale = figure.scale.bind(figure);
    const domain = Array.from({length: MAX_PICK_BANDS + 1}, (_, index) => `kind ${index}`);
    const crowded = Object.assign(figure, {
      scale: (name: string) =>
        name === 'x' ? {type: 'band', domain, range: [40, 620], bandwidth: 0, apply: () => 40} : scale(name)
    });

    expect(() => readPlotPick(crowded, ['x'])).toThrow(
      'This x axis has more than 10,000 categories, the most a chart can pick along. Plot fewer categories, or draw it without a pick.'
    );
  });

  test("refuses an axis the figure lacks, in the author's words", () => {
    const figure = createDotFigure(HIGHS);
    const scale = figure.scale.bind(figure);
    const flat = Object.assign(figure, {scale: (name: string) => (name === 'y' ? undefined : scale(name))});

    expect(() => readPlotPick(flat, ['y'])).toThrow(
      'This Observable Plot chart has no y axis to pick along.'
    );
  });
});
