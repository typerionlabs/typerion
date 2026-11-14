import {expect, test} from '@playwright/test';

import {SEATTLE_DAYS} from './nativeChartMarks.fixture.ts';
import {openNotebookText} from './page.fixture.ts';

/** Each native language starts its kernel and chart packages on its first run. */
const FIRST_RUN_MS = 240_000;
const NATIVE_TEST_MS = 3 * FIRST_RUN_MS;

// The PoC uses these plots and the last mark as its shared contract:
// poc/src/nodes/library/chartsNotebook.ts:92-139 and poc/e2e/charts.spec.ts:95-126.
const NOTEBOOK = `---
typerion: 1
title: Native chart marks
---

\`\`\`csv {#days key=day types="day:text"}
${SEATTLE_DAYS}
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
`;

test('native charts speak their last mark and show all plotted weather data', async ({page}) => {
  test.setTimeout(NATIVE_TEST_MS);
  await openNotebookText(page, 'native-chart-marks.typerion.md', NOTEBOOK);

  for (const name of ['matplotlib', 'base', 'lattice']) {
    await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
    const output = page.getByRole('region', {name: `Output of cell ${name}`});
    const chart = page.frameLocator(`iframe[title="Figure of cell ${name}"]`).locator('[data-display]');
    // Earlier data output can grow while the native lane starts, so reach the figure once it exists.
    await output.locator('figure').scrollIntoViewIfNeeded({timeout: FIRST_RUN_MS});
    await expect(chart).toHaveAttribute('tabindex', '0', {timeout: FIRST_RUN_MS});
    await chart.focus();
    await page.keyboard.press('End');
    await expect(chart.locator('[data-hover-said]')).toHaveText(
      'Day: Dec 31, 2025, High (°C): 5.7. 365 of 365.',
      {timeout: FIRST_RUN_MS}
    );

    await output.getByRole('button', {name: 'Show data', exact: true}).click();
    const table = output.getByRole('group', {name: `Table of cell ${name}`});
    await expect(table.getByRole('status')).toContainText('365', {timeout: FIRST_RUN_MS});
    await expect(table.getByRole('columnheader', {name: 'Day', exact: true})).toBeVisible();
    await expect(table.getByRole('columnheader', {name: 'High (°C)', exact: true})).toBeVisible();
    await expect(table.getByRole('row').filter({hasText: '2025-01-01'})).toContainText('7.2');
    await table.getByRole('searchbox', {name: `Search Table of cell ${name}`}).fill('2025-12-31');
    await expect(table.getByRole('row').filter({hasText: '2025-12-31'})).toContainText('5.7', {
      timeout: FIRST_RUN_MS
    });
  }
});
