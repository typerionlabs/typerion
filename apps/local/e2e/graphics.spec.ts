import {readFile} from 'node:fs/promises';

import type {Locator} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {PLOTLY_LOCK} from './plotly.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const LOAD_MS = 240_000;
const REDRAW_MS = 60_000;
const START_LEVEL = 64;
const NEXT_LEVEL = 25;
const VIEWS = ['canvas', 'svg', 'pixi', 'three'] as const;
const GRAPHICS_URL = new URL('../../../packages/library/src/notebooks/graphics.typerion.md', import.meta.url);
const CHARTS = [
  {
    name: 'vega',
    language: 'ts',
    source: `import {value} from 'cell:value';
import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{Step: 0, Level: 0}, {Step: 1, Level: value}]},
  mark: 'line',
  encoding: {x: {field: 'Step', type: 'quantitative'}, y: {field: 'Level', type: 'quantitative', scale: {domain: [0, 100]}}}
});`
  },
  {
    name: 'plot',
    language: 'ts',
    source: `import {value} from 'cell:value';
import {chart} from 'typerion:view';
import * as Plot from '@observablehq/plot';
chart(Plot.plot({y: {domain: [0, 100]}, marks: [Plot.line([{Step: 0, Level: 0}, {Step: 1, Level: value}], {x: 'Step', y: 'Level'})]}));`
  },
  {
    name: 'matplotlib',
    language: 'python',
    source: `from cell.value import value
from typerion.view import chart
import matplotlib.pyplot as plt
figure, axes = plt.subplots()
axes.plot([0, 1], [0, value])
axes.set_xlabel('Step')
axes.set_ylabel('Level')
axes.set_ylim(0, 100)
chart(figure)`
  },
  {
    name: 'altair',
    language: 'python',
    source: `from cell.value import value
from typerion.view import chart
import altair as alt
chart(alt.Chart(alt.Data(values=[{'Step': 0, 'Level': 0}, {'Step': 1, 'Level': value}])).mark_line().encode(x='Step:Q', y=alt.Y('Level:Q', scale=alt.Scale(domain=[0, 100]))))`
  },
  {
    name: 'plotly-python',
    language: 'python',
    source: `from cell.value import value
from typerion.view import chart
import plotly.graph_objects as go
figure = go.Figure(go.Scatter(x=[0, 1], y=[0, value], mode='lines'))
figure.update_layout(xaxis_title='Step', yaxis_title='Level', yaxis_range=[0, 100])
chart(figure)`
  },
  {
    name: 'ggplot',
    language: 'r',
    source: `library(ggplot2)
value <- cell.value::value
typerion::chart(ggplot(data.frame(Step = c(0, 1), Level = c(0, value)), aes(Step, Level)) + geom_line() + ylim(0, 100) + labs(x = 'Step', y = 'Level'))`
  },
  {
    name: 'plotly-r',
    language: 'r',
    source: `library(plotly)
value <- cell.value::value
typerion::chart(layout(plot_ly(x = c(0, 1), y = c(0, value), type = 'scatter', mode = 'lines'), xaxis = list(title = 'Step'), yaxis = list(title = 'Level', range = c(0, 100))))`
  },
  {
    name: 'base',
    language: 'r',
    source: `value <- cell.value::value
typerion::chart(plot(c(0, 1), c(0, value), type = 'l', xlab = 'Step', ylab = 'Level', ylim = c(0, 100)))`
  },
  {
    name: 'lattice',
    language: 'r',
    source: `value <- cell.value::value
typerion::chart(lattice::xyplot(Level ~ Step, data.frame(Step = c(0, 1), Level = c(0, value)), type = 'l', ylim = c(0, 100), xlab = 'Step', ylab = 'Level'))`
  }
] as const;

/*
 * Tests.
 */

test('Canvas 2D, SVG, PixiJS and three.js each repaint when their shared slider moves', async ({
  page
}, testInfo) => {
  test.setTimeout(LOAD_MS * 2);
  await openNotebookText(page, 'graphics.typerion.md', await readFile(GRAPHICS_URL, 'utf8'));
  const slider = page
    .getByRole('article', {name: 'Cell level', exact: true})
    .getByRole('slider', {name: 'Level', exact: true});
  await expect(slider).toHaveValue(String(START_LEVEL), {timeout: LOAD_MS});
  for (const name of VIEWS) {
    const frame = page.locator(`iframe[title="View of cell ${name}"]`);
    const shape = frame.contentFrame().locator(name === 'svg' ? 'svg' : 'canvas');
    await expect(shape).toBeVisible({timeout: LOAD_MS});
    await frame.scrollIntoViewIfNeeded();
    const before = await captureSettledShape(frame, shape);
    await slider.fill(String(NEXT_LEVEL));
    await expect
      .poll(
        async () => {
          await frame.scrollIntoViewIfNeeded();
          return (await shape.screenshot()).equals(before);
        },
        {timeout: REDRAW_MS, message: `${name} must repaint its visible ring`}
      )
      .toBe(false);
    await shape.screenshot({path: testInfo.outputPath(`${name}-${NEXT_LEVEL}.png`)});
    await slider.fill(String(START_LEVEL));
    await expect
      .poll(
        async () => {
          await frame.scrollIntoViewIfNeeded();
          return (await shape.screenshot()).equals(before);
        },
        {timeout: REDRAW_MS, message: `${name} must restore the original ring`}
      )
      .toBe(true);
  }
});

for (const drawing of CHARTS) {
  test(`${drawing.name} redraws its real figure and details after a slider move`, async ({
    page
  }, testInfo) => {
    test.setTimeout(LOAD_MS * 2);
    await openNotebookText(
      page,
      'drawing-slider.typerion.md',
      `---
typerion: 1
title: Drawing slider
---

\`\`\`ts {#level}
import {slider} from 'typerion:input';
export const level = slider({label: 'Level', min: 0, max: 100, value: ${START_LEVEL}, step: 1});
\`\`\`

\`\`\`ts {#value}
import {level} from 'cell:level';
export const value = level.get();
\`\`\`

\`\`\`${drawing.language} {#drawing}
${drawing.source}
\`\`\`

${PLOTLY_LOCK.replace('[pypi]', '[npm]\n"@observablehq/plot" = "0.6.17"\n\n[pypi]')}`
    );
    // A figure's frame loads only as it nears the screen, which the rows above it can push past on a
    // phone, so the test brings it there as a reader would.
    await page.getByRole('article', {name: 'Cell drawing', exact: true}).scrollIntoViewIfNeeded();
    const frame = page.locator('iframe[title="Figure of cell drawing"]');
    const chart = frame.contentFrame().locator('[data-display]');
    await expect(chart).toHaveAttribute('tabindex', '0', {timeout: LOAD_MS});
    await chart.focus();
    await page.keyboard.press('End');
    await expect(chart.locator('[data-hover-said]')).toContainText(`Level: ${START_LEVEL}`);
    await chart.press('Escape');
    await chart.scrollIntoViewIfNeeded();
    const before = await chart.screenshot();
    await page
      .getByRole('article', {name: 'Cell level', exact: true})
      .getByRole('slider', {name: 'Level', exact: true})
      .fill(String(NEXT_LEVEL));
    await expect
      .poll(
        async () => {
          await chart.focus();
          await page.keyboard.press('End');
          return chart.locator('[data-hover-said]').textContent();
        },
        {timeout: REDRAW_MS}
      )
      .toContain(`Level: ${NEXT_LEVEL}`);
    await chart.press('Escape');
    await chart.scrollIntoViewIfNeeded();
    const after = await chart.screenshot({path: testInfo.outputPath(`${drawing.name}-${NEXT_LEVEL}.png`)});
    expect(
      after.equals(before),
      'The real rendered geometry must follow the slider, not only its details.'
    ).toBe(false);
  });
}

/*
 * Helpers.
 */

/**
 * A visible canvas can still move as the surrounding code finishes layout, changing its clipped edge.
 * @sideEffect Scrolls to the frame and waits for consecutive identical captures.
 */
async function captureSettledShape(frame: Locator, shape: Locator): Promise<Buffer> {
  let previous = await shape.screenshot();
  await expect
    .poll(
      async () => {
        await frame.scrollIntoViewIfNeeded();
        const current = await shape.screenshot();
        const hasSettled = current.equals(previous);
        previous = current;
        return hasSettled;
      },
      {timeout: REDRAW_MS, message: 'The initial drawing must settle before the slider moves'}
    )
    .toBe(true);
  return previous;
}
