import {expect, test} from '@playwright/test';
import type {Locator} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

/*
 * Constants.
 */

const LOAD_MS = 300_000;
const RERUN_MS = 60_000;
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
    await openNotebookText(
      page,
      'maps.typerion.md',
      `---\ntyperion: 1\ntitle: Countries\n---\n\n\`\`\`${map.language} {#world}\n${map.source}\n\`\`\`\n\n\`\`\`${map.language} {#reader}\n${map.reader}\n\`\`\`\n`
    );
    await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
    const frame = page.frameLocator('iframe[title="Figure of cell world"]');
    const chart = frame.locator('[data-display]');
    await expect(chart).toHaveAttribute('tabindex', '0', {timeout: LOAD_MS});
    const result = page.getByRole('table').filter({hasText: 'countries'}).getByRole('cell');
    await expect(result).toHaveText('empty', {timeout: LOAD_MS});
    const world = page.getByRole('article', {name: 'Cell world', exact: true});
    const finished = world.getByRole('status', {name: /^Ran in/});
    await chart.focus();
    await page.keyboard.press('Home');
    await expect(chart.locator('[data-hover-said]')).toContainText('1 of 177');
    await page.keyboard.press('Enter');
    await expect(result).toHaveText(map.first, {timeout: RERUN_MS});
    await expect(finished).toBeVisible({timeout: RERUN_MS});
    const country = chart.locator('[data-mark-picked]');
    await expect(country).toHaveCount(1, {timeout: RERUN_MS});
    const pathIndex = await country.evaluate(shape =>
      Array.from(shape.closest('[data-display]')?.querySelectorAll('svg path') ?? []).indexOf(shape)
    );
    const shape = chart.locator('svg path').nth(pathIndex);
    const inside = await readInsideCountry(country);
    await chart.click({position: inside});
    await expect(result).toHaveText('empty', {timeout: RERUN_MS});
    await expect(finished).toBeVisible({timeout: RERUN_MS});
    await chart.click({position: await readInsideCountry(shape)});
    await expect(result).toHaveText(map.first, {timeout: RERUN_MS});
    await expect(finished).toBeVisible({timeout: RERUN_MS});
    await page.screenshot({path: info.outputPath(`${map.language}-country.png`)});
    await chart.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', {name: 'Show 2 picked', exact: true})).toBeVisible({
      timeout: RERUN_MS
    });
    await expect(finished).toBeVisible({timeout: RERUN_MS});
    await chart.focus();
    await page.keyboard.press('Escape');
    await expect(result).toHaveText('empty', {timeout: RERUN_MS});
  });
}

/*
 * Helpers.
 */

/** @sideEffect Hit-tests a country's painted shape, including countries that cross the dateline. */
async function readInsideCountry(country: Locator): Promise<{x: number; y: number}> {
  await country.scrollIntoViewIfNeeded();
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
