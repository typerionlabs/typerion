import {expect, test} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

/*
 * Constants.
 */

const LOAD_MS = 180_000;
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

\`\`\`toml {.lock}
[pypi]
altair = { version = "6.3.0", sha256 = "7defb6ca730676dfc99a299768e2769f51585fcb3dc960ea71aacc368929d65e" }
attrs = { version = "26.1.0", sha256 = "0506ebb8e46c83017941a7239eecb2f74420d332cf1f341bddc43a217ab0bb66" }
jinja2 = { version = "3.1.6", sha256 = "9330ec9cf2241fb8fc352928ea5e72016bf82de1d3d3b71ffea52a093a3ebab8" }
jsonschema = { version = "4.26.0", sha256 = "7ce77bd37ad161555c166d815bf1bc84980fd388a74059c73c9bc9214faa0a6e" }
jsonschema-specifications = { version = "2025.9.1", sha256 = "8e4353ea148aca60a2ea2aabbc068a62cf8d3deab5ee3ef91cfb991ecdb61c1b" }
markupsafe = { version = "3.0.3", sha256 = "b44c364dc0d19e4210ce68ab77833c2b5d608f78fe6966263add4fc1fa667d97" }
narwhals = { version = "2.18.1", sha256 = "1cc4f6985e9d93cd427ea20ff8248d0b6ef9ba385971162462bfb2666aea737f" }
packaging = { version = "26.1", sha256 = "565acbbea54da30348b6d68b6a54373e6f777987db9f1db6966b4b3a5060d303" }
pyrsistent = { version = "0.20.0", sha256 = "6252303d76b705f83c68a78fd2d7860be5b39f84482fee8aced8b52d7fd5ae80" }
referencing = { version = "0.37.0", sha256 = "db67659fe2ec73040d2b9785f0c8a7c45b8c1ca03dc2cd8e8b1fbc6f752854d8" }
rpds-py = { version = "0.30.0", sha256 = "9997dcfaee4465d4e877397c0f95fb9ec1dddb0e9da6dac94e96ff9621cdcd05" }
six = { version = "1.17.0", sha256 = "228c50f73aa7addf2c2ccf2979c256802a59ab69cad8152b31b9443cc8140f42" }
typing-extensions = { version = "4.15.0", sha256 = "4fec68770a05408e668a4fa53d6bf4f0f684b9dacf820c7c5d6e97d3ad225e29" }
\`\`\`
`;

/*
 * Tests.
 */

test('native Altair draws its authored chart and exposes its real backing rows', async ({page}) => {
  test.setTimeout(3 * LOAD_MS);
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
  await expect(bars).toHaveCount(2, {timeout: LOAD_MS});
  await expect(bars.first()).toBeVisible();
  await expect(bars.first()).toHaveCSS('fill', 'rgb(255, 0, 0)');
  await expect(output.locator('svg[role="graphics-document"]')).toHaveAttribute(
    'aria-label',
    'Rainfall by day'
  );
  await expect(output.locator('.role-axis-label text').first()).toHaveCSS('font-size', '17px');

  await page.getByRole('button', {name: 'Show data', exact: true}).click();
  const table = page.getByRole('table').filter({hasText: 'station'});
  await expect(table.getByRole('row').nth(1).getByRole('cell')).toHaveText(['Mon', '3', 'North']);
  await expect(table.getByRole('row').nth(2).getByRole('cell')).toHaveText(['Tue', '1.25', 'South']);
});
