import type {Locator, Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const LOAD_MS = 300_000;
const RERUN_MS = 60_000;
/** Long enough that keys pressed as a pick's rerun finishes land while any redraw it starts is under way. */
const SHAPES_DELAY_MS = 5_000;
const MAPS = [
  {
    language: 'ts',
    first: 'United States of America',
    source: `import {chart} from 'typerion:view';
const topology = await (await fetch('/data/countries-110m.json')).json() as {objects: {countries: {geometries: {properties: {name: string}}[]}}};
const rows = topology.objects.countries.geometries.map(shape => ({country: shape.properties.name}));
export const picked = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  width: 560, height: 280, data: {values: rows},
  transform: [{lookup: 'country', from: {data: {url: '/data/countries-110m.json', format: {type: 'topojson', feature: 'countries'}}, key: 'properties.name'}, as: 'shape'}],
  projection: {type: 'equalEarth', scale: 103, translate: [280, 140]},
  mark: 'geoshape', encoding: {shape: {field: 'shape', type: 'geojson'}, tooltip: [{field: 'country', title: 'Country'}]}
}, {pick: 'points', label: 'Countries'});`,
    reader: `import {picked} from 'cell:world';
import {table} from 'typerion:view';
table([{countries: picked.get().rows.map(row => row.country).join(',') || 'empty'}]);`
  },
  {
    language: 'python',
    first: 'United States of America',
    source: `import json
import altair as alt
from typerion.view import chart
with open('/data/countries-110m.json') as file:
    topology = json.load(file)
rows = [{'country': shape['properties']['name']} for shape in topology['objects']['countries']['geometries']]
shapes = alt.UrlData('/data/countries-110m.json', format=alt.DataFormat(type='topojson', feature='countries'))
picked = chart(alt.Chart(alt.Data(values=rows)).transform_lookup(
    lookup='country', from_=alt.LookupData(shapes, key='properties.name'), as_='shape',
).mark_geoshape().encode(
    shape=alt.Shape('shape:G'), tooltip=[alt.Tooltip('country:N', title='Country')],
).project(type='equalEarth', scale=103, translate=[280, 140]).properties(width=560, height=280), pick='points', label='Countries')
__all__ = ['picked']`,
    reader: `from cell.world import picked
from typerion.view import table
table([{'countries': ','.join(str(row['country']) for row in picked.rows) or 'empty'}])`
  },
  {
    language: 'r',
    first: 'Mexico',
    source: `library(ggplot2)
shapes <- sf::st_read('/data/countries-110m.json', layer = 'countries', crs = 4326, quiet = TRUE)
world <- suppressWarnings(sf::st_wrap_dateline(shapes))[, 'name']
names(world)[names(world) == 'name'] <- 'country'
#' @export
picked <- typerion::chart(ggplot(world) + geom_sf(fill = 'steelblue', linewidth = 0.1) +
  coord_sf(crs = '+proj=eqearth') + theme_void(), pick = 'points', label = 'Countries', width = 7, height = 3.4)`,
    reader: `picked <- cell.world::picked
value <- if (nrow(picked$rows) == 0) 'empty' else paste(picked$rows$country, collapse = ',')
typerion::table(data.frame(countries = value))`
  }
] as const;

/*
 * Tests.
 */

for (const map of MAPS) {
  test(`${map.language} countries pick by keyboard and click and rerun their reader`, async ({
    page
  }, info) => {
    test.setTimeout(2 * LOAD_MS);
    const {frameElement, chart, result} = await openMap(page, map);
    const pick = async (gesture: () => Promise<void>, pickedCount: number): Promise<void> => {
      await gesture();
      await expect(chart.locator('[data-mark-picked]')).toHaveCount(pickedCount, {timeout: RERUN_MS});
      await expect(chart).toHaveAttribute('data-point-picking', '');
    };
    await chart.focus();
    await page.keyboard.press('Home');
    await expect(chart.locator('[data-hover-said]')).toContainText('1 of 177');
    await pick(() => page.keyboard.press('Enter'), 1);
    await expect(result).toHaveText(map.first, {timeout: RERUN_MS});
    const country = chart.locator('[data-mark-picked]');
    const pathIndex = await country.evaluate(shape =>
      Array.from(shape.closest('[data-display]')?.querySelectorAll('svg path') ?? []).indexOf(shape)
    );
    const shape = chart.locator('svg path').nth(pathIndex);
    const inside = await readInsideCountry(frameElement, country);
    await pick(() => chart.click({position: inside}), 0);
    await expect(result).toHaveText('empty', {timeout: RERUN_MS});
    const again = await readInsideCountry(frameElement, shape);
    await pick(() => chart.click({position: again}), 1);
    await expect(result).toHaveText(map.first, {timeout: RERUN_MS});
    await page.screenshot({path: info.outputPath(`${map.language}-country.png`)});
    await chart.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await pick(() => page.keyboard.press('Enter'), 2);
    await expect(page.getByRole('button', {name: 'Show 2 picked', exact: true})).toBeVisible();
    await chart.focus();
    await page.keyboard.press('Escape');
    await expect(result).toHaveText('empty', {timeout: RERUN_MS});
  });

  test(`${map.language} countries take keys at once while a pick reruns the cell`, async ({page}) => {
    test.setTimeout(2 * LOAD_MS);
    const {chart, result} = await openMap(page, map);
    // Slow shapes hold any redraw a pick's rerun starts, so the keys after it land while one is under way.
    await page.route('**/data/countries-110m.json', async route => {
      await new Promise(resolve => setTimeout(resolve, SHAPES_DELAY_MS));
      await route.fallback();
    });
    await chart.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect(result).toHaveText(map.first, {timeout: RERUN_MS});
    for (const key of ['Escape', 'Home', 'ArrowRight', 'Enter']) {
      await page.keyboard.press(key);
    }
    // Escape let go of the first country, so only the second stays picked. Lost keys keep the first.
    await expect(chart.locator('[data-mark-picked]')).toHaveCount(1, {timeout: RERUN_MS});
    await expect(result).not.toHaveText(/empty|,/, {timeout: RERUN_MS});
    await expect(result).not.toContainText(map.first, {timeout: RERUN_MS});
    await expect(page.getByRole('button', {name: 'Show 1 picked', exact: true})).toBeVisible();
  });
}

/*
 * Helpers.
 */

/** @sideEffect Opens a notebook of the map and its reader, and runs both until the map takes keys. */
async function openMap(page: Page, map: (typeof MAPS)[number]) {
  await openNotebookText(
    page,
    'maps.typerion.md',
    `---\ntyperion: 1\ntitle: Countries\n---\n\n\`\`\`${map.language} {#world}\n${map.source}\n\`\`\`\n\n\`\`\`${map.language} {#reader}\n${map.reader}\n\`\`\`\n`
  );
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  const frameElement = page.locator('iframe[title="Figure of cell world"]');
  const chart = frameElement.contentFrame().locator('[data-display]');
  await expect(chart).toHaveAttribute('tabindex', '0', {timeout: LOAD_MS});
  const result = page.getByRole('table').filter({hasText: 'countries'}).getByRole('cell');
  await expect(result).toHaveText('empty', {timeout: LOAD_MS});
  return {frameElement, chart, result};
}

/**
 * A point inside a country's painted shape, including a country that crosses the dateline.
 * @sideEffect Scrolls the chart's frame to the middle of the page.
 */
async function readInsideCountry(frameElement: Locator, country: Locator): Promise<{x: number; y: number}> {
  // Centered, since a country scrolled only just into view can sit under the page's sticky bar.
  await frameElement.evaluate(element => element.scrollIntoView({block: 'center'}));
  return country.evaluate(shape => {
    const root = shape.closest('[data-display]');
    if (root === null) {
      throw new Error('The country has no chart.');
    }
    const box = shape.getBoundingClientRect();
    const corner = root.getBoundingClientRect();
    const steps = 40;
    const inset = 3;
    for (let row = 1; row < steps; row += 1) {
      for (let column = 1; column < steps; column += 1) {
        const x = box.left + (box.width * column) / steps;
        const y = box.top + (box.height * row) / steps;
        const isInside = [
          [x, y],
          [x - inset, y],
          [x + inset, y],
          [x, y - inset],
          [x, y + inset]
        ].every(([px, py]) => document.elementFromPoint(px!, py!) === shape);
        if (isInside) {
          return {x: x - corner.left, y: y - corner.top};
        }
      }
    }
    throw new Error('The country has no painted interior.');
  });
}
