import {expect, test} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: Altair figures
---

\`\`\`python {#rain}
from typerion.view import chart
import altair as alt

rows = [{'day': 'Mon', 'rain': 3, 'station': 'North'}, {'day': 'Tue', 'rain': 1.25, 'station': 'South'}]
figure = alt.Chart(alt.Data(values=rows)).mark_bar(color='red').encode(x='day:N', y='rain:Q')
figure = figure.properties(description='Authored description').configure_axis(labelFontSize=17)
chart(figure, alt='Rainfall by day')
\`\`\`
`;

/*
 * Tests.
 */

test('native Altair draws its authored chart and exposes its real backing rows', async ({page}) => {
  test.setTimeout(3 * LANGUAGE_LOAD_MS);
  await openNotebookText(page, 'altair.typerion.md', NOTEBOOK);
  const displayResponse = page.waitForResponse(
    response => new URL(response.url()).pathname === '/display.html'
  );
  await page.getByRole('button', {name: 'Run cell rain', exact: true}).click();
  const policy = (await displayResponse).headers()['content-security-policy'];
  if (policy === undefined) {
    throw new Error('The actual Altair display response sent no CSP.');
  }
  expect(policy).not.toContain("'unsafe-eval'");

  const output = page.frameLocator('iframe[title="Figure of cell rain"]');
  const bars = output.locator('svg .mark-rect.role-mark path');
  await expect(bars).toHaveCount(2, {timeout: LANGUAGE_LOAD_MS});
  await expect(bars.first()).toBeVisible();
  await expect(bars.first()).toHaveCSS('fill', 'rgb(255, 0, 0)');
  await expect(output.locator('[data-display][role="graphics-document"]')).toHaveAttribute(
    'aria-label',
    'Rainfall by day'
  );
  await expect(output.locator('.role-axis-label text').first()).toHaveCSS('font-size', '17px');

  await page.getByRole('button', {name: 'Show data', exact: true}).click();
  const table = page.getByRole('table').filter({hasText: 'station'});
  await expect(table.getByRole('row').nth(1).getByRole('cell')).toHaveText(['Mon', '3', 'North']);
  await expect(table.getByRole('row').nth(2).getByRole('cell')).toHaveText(['Tue', '1.25', 'South']);
});
