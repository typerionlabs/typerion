import {expect, test} from '@playwright/test';

import {SEATTLE_DAYS} from './nativeChartMarks.fixture.ts';
import {openNotebookText} from './page.fixture.ts';
import {PLOTLY_LOCK} from './plotly.fixture.ts';

/** Each native language starts its kernel and chart packages on its first run. */
const FIRST_RUN_MS = 240_000;
const NATIVE_TEST_MS = 3 * FIRST_RUN_MS;

const NOTEBOOK = `---
typerion: 1
title: Native chart marks
---

\`\`\`csv {#days key=day types="day:text"}
${SEATTLE_DAYS}
\`\`\`
\`\`\`ts {#vega}
import {rows} from 'cell:days';
import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: rows},
  mark: 'line',
  encoding: {
    x: {field: 'day', type: 'temporal', title: 'Day'},
    y: {field: 'high', type: 'quantitative', title: 'High (°C)'}
  }
});
\`\`\`

\`\`\`ts {#plot}
import * as Plot from '@observablehq/plot';
import {rows} from 'cell:days';
import {chart} from 'typerion:view';
chart(Plot.plot({
  x: {label: 'Day'}, y: {label: 'High (°C)'},
  marks: [Plot.line(rows.map(row => ({...row, day: new Date(row.day)})), {x: 'day', y: 'high'})]
}));
\`\`\`


\`\`\`python {#matplotlib}
import matplotlib.pyplot as plt
from datetime import date
from typerion.view import chart
from cell.days import rows

figure, axes = plt.subplots(figsize=(7, 2.2))
axes.plot([date.fromisoformat(row['day']) for row in rows], [row['high'] for row in rows], linewidth=1)
axes.set_xlabel('Day')
axes.set_ylabel('High (°C)')
figure.tight_layout()
chart(figure)
\`\`\`
\`\`\`python {#plotly-python}
from datetime import date
from typerion.view import chart
from cell.days import rows
import plotly.graph_objects as go
figure = go.Figure(go.Scatter(x=[date.fromisoformat(row['day']) for row in rows], y=[row['high'] for row in rows], mode='lines'))
figure.update_layout(xaxis_title='Day', yaxis_title='High (°C)')
chart(figure)
\`\`\`

\`\`\`r {#ggplot}
library(ggplot2)
days <- cell.days::rows
days$day <- as.Date(days$day)
typerion::chart(ggplot(days, aes(day, high)) + geom_line() + labs(x = "Day", y = "High (°C)"))
\`\`\`

\`\`\`r {#plotly-r}
library(plotly)
days <- cell.days::rows
days$day <- as.Date(days$day)
typerion::chart(layout(plot_ly(days, x = ~day, y = ~high, type = "scatter", mode = "lines"),
  xaxis = list(title = "Day"), yaxis = list(title = "High (°C)")))
\`\`\`


\`\`\`r {#base}
days <- cell.days::rows
typerion::chart({
  par(mar = c(4, 4, 1, 1))
  plot(as.Date(days$day), days$high, type = "l", xlab = "Day", ylab = "High (°C)")
}, width = 7, height = 2.2)
\`\`\`

\`\`\`r {#lattice}
days <- cell.days::rows
days$day <- as.Date(days$day)
typerion::chart(
  lattice::xyplot(high ~ day, data = days, type = "l", xlab = "Day", ylab = "High (°C)"),
  width = 7, height = 2.2
)
\`\`\`

${PLOTLY_LOCK.replace('[pypi]', '[npm]\n"@observablehq/plot" = "0.6.17"\n\n[pypi]')}
`;

for (const timezoneId of ['America/Los_Angeles', 'Pacific/Auckland']) {
  test.describe(`calendar days in ${timezoneId}`, () => {
    test.use({timezoneId});

    for (const name of [
      'vega',
      'plot',
      'matplotlib',
      'plotly-python',
      'ggplot',
      'plotly-r',
      'base',
      'lattice'
    ]) {
      test(`${name} speaks weather marks in the same words and shows all plotted data`, async ({page}) => {
        test.setTimeout(NATIVE_TEST_MS);
        await openNotebookText(page, 'native-chart-marks.typerion.md', NOTEBOOK);
        await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
        const output = page.getByRole('region', {name: `Output of cell ${name}`});
        const chart = page.frameLocator(`iframe[title="Figure of cell ${name}"]`).locator('[data-display]');
        // Earlier data output can grow while the native lane starts, so reach the figure once it exists.
        await output.locator('figure').scrollIntoViewIfNeeded({timeout: FIRST_RUN_MS});
        await expect(chart).toHaveAttribute('tabindex', '0', {timeout: FIRST_RUN_MS});
        await chart.focus();
        await page.keyboard.press('Home');
        await expect(chart.locator('[data-hover-said]')).toHaveText(
          'Day: Jan 01, 2025, High (°C): 7.2. 1 of 365.'
        );
        await page.keyboard.press('ArrowRight');
        await expect(chart.locator('[data-hover-said]')).toHaveText(
          'Day: Jan 02, 2025, High (°C): 7.1. 2 of 365.'
        );
        await page.keyboard.press('End');
        await expect(chart.locator('[data-hover-said]')).toHaveText(
          'Day: Dec 31, 2025, High (°C): 5.7. 365 of 365.'
        );

        await output.getByRole('button', {name: 'Show data', exact: true}).click();
        const table = output.getByRole('group', {name: `Table of cell ${name}`});
        await expect(table.getByRole('status')).toContainText('365', {timeout: FIRST_RUN_MS});
        await expect(table.getByRole('row').filter({hasText: '2025-01-01'})).toContainText('7.2');
        await table.getByRole('searchbox', {name: `Search Table of cell ${name}`}).fill('2025-12-31');
        await expect(table.getByRole('row').filter({hasText: '2025-12-31'})).toContainText('5.7', {
          timeout: FIRST_RUN_MS
        });
      });
    }
  });
}

for (const geometry of ['boxplot', 'violin']) {
  test(`ggplot ${geometry} speaks group summaries and shows one data row per group`, async ({page}) => {
    test.setTimeout(NATIVE_TEST_MS);
    const name = `ggplot-${geometry}`;
    const notebook = `---
typerion: 1
title: Group summaries
---

\`\`\`r {#${name}}
library(ggplot2)
data <- data.frame(Kind = rep(c("clear", "cloudy"), each = 9), High = c(1:9, 11:19))
typerion::chart(ggplot(data, aes(Kind, High)) + geom_${geometry}() +
  labs(x = "Kind", y = "High (°C)"))
\`\`\`

${PLOTLY_LOCK}
`;
    await openNotebookText(page, 'group-summaries.typerion.md', notebook);
    await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
    const output = page.getByRole('region', {name: `Output of cell ${name}`});
    const chart = page.frameLocator(`iframe[title="Figure of cell ${name}"]`).locator('[data-display]');
    await output.locator('figure').scrollIntoViewIfNeeded({timeout: FIRST_RUN_MS});
    await expect(chart).toHaveAttribute('tabindex', '0', {timeout: FIRST_RUN_MS});
    await chart.focus();
    await page.keyboard.press('Home');
    const first =
      geometry === 'boxplot'
        ? 'Kind: clear, Max of High (°C): 9, Q3 of High (°C): 7, Median of High (°C): 5, Q1 of High (°C): 3, Min of High (°C): 1.'
        : 'Kind: clear, High (°C): 1 – 9.';
    const last =
      geometry === 'boxplot'
        ? 'Kind: cloudy, Max of High (°C): 19, Q3 of High (°C): 17, Median of High (°C): 15, Q1 of High (°C): 13, Min of High (°C): 11.'
        : 'Kind: cloudy, High (°C): 11 – 19.';
    await expect(chart.locator('[data-hover-said]')).toHaveText(`${first} 1 of 2.`);
    await page.keyboard.press('ArrowRight');
    await expect(chart.locator('[data-hover-said]')).toHaveText(`${last} 2 of 2.`);
    await page.keyboard.press('Home');
    await expect(chart.locator('[data-hover-said]')).toHaveText(`${first} 1 of 2.`);
    await page.keyboard.press('End');
    await expect(chart.locator('[data-hover-said]')).toHaveText(`${last} 2 of 2.`);

    await output.getByRole('button', {name: 'Show data', exact: true}).click();
    const table = output.getByRole('group', {name: `Table of cell ${name}`});
    await expect(table.getByRole('row')).toHaveCount(3);
    await expect(table.getByRole('row').filter({hasText: 'clear'}).getByRole('cell')).toHaveText(
      geometry === 'boxplot' ? ['clear', '9', '7', '5', '3', '1'] : ['clear', '1 – 9']
    );
    await expect(table.getByRole('row').filter({hasText: 'cloudy'}).getByRole('cell')).toHaveText(
      geometry === 'boxplot' ? ['cloudy', '19', '17', '15', '13', '11'] : ['cloudy', '11 – 19']
    );
  });
}
