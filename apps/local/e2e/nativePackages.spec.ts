import type {Page} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const VEGA_URL = 'https://cdn.jsdelivr.net/npm/vega-embed@7.3.0/build/vega-embed.min.js';

/*
 * Tests.
 */

test('a Python chart names a refused axes library in plain words', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  await page.route(VEGA_URL, route => route.fulfill({status: 403}));
  await openPython(
    page,
    `import altair as alt
from typerion.view import chart
chart(alt.Chart(alt.Data(values=[{'high': 3}, {'high': 7}])).mark_bar().encode(
    x=alt.X('high:Q', bin=alt.Bin(step=2)), y='count():Q'))`
  );
  await page.getByRole('button', {name: 'Run cell packages', exact: true}).click();
  const notice = page.getByRole('article', {name: 'Cell packages', exact: true}).getByRole('alert');
  await expect(notice).toBeVisible({timeout: LANGUAGE_LOAD_MS});
  await expect(notice).toContainText(/chart.*library.*load/i);
  await expect(notice.getByRole('button', {name: 'Retry', exact: true})).toBeVisible();
});

test('SDK, pure Python and differently named distributions run, and unsupported wheels explain why', async ({
  page
}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 3);
  const source = `import pandas as pd
import humanize
import yaml
print(humanize.naturaldelta(pd.Timedelta(days=13)))
print(yaml.safe_load('December: 232.2')['December'])`;
  await openPython(page, source);
  await page.getByRole('button', {name: 'Run cell packages', exact: true}).click();
  const cell = page.getByRole('article', {name: 'Cell packages', exact: true});
  const output = page.getByRole('region', {name: 'Output of cell packages', exact: true});
  await expect(output).toContainText('13 days', {timeout: LANGUAGE_LOAD_MS});
  await expect(output).toContainText('232.2');
  await rewritePython(page, `${source}\nimport torch`);
  await expect(cell.getByRole('list', {name: 'Type errors'})).toContainText(
    /`torch` [\d.]+ has no pure-Python wheel on PyPI, so it cannot run in the browser\./,
    {timeout: LANGUAGE_LOAD_MS}
  );
});

test('a PyPI wheel checks its actual API while a missing project names its refusal', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  await openPython(page, 'import humanize\nhumanize.intcomma_typo(1234)\nimport typerion_no_such_package');
  const problems = page
    .getByRole('article', {name: 'Cell packages', exact: true})
    .getByRole('list', {name: 'Type errors'});
  await expect(problems).toContainText('intcomma_typo', {timeout: LANGUAGE_LOAD_MS});
  await expect(problems).toContainText(
    '`typerion_no_such_package` is not a Pyodide package or a PyPI project.'
  );
  await expect(problems).not.toContainText('Cannot resolve imported module `humanize`');
});

test('small and heavy R packages run, and a missing package explains why', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  await openNotebookText(
    page,
    'r-packages.typerion.md',
    `---
typerion: 1
title: R packages
---

\`\`\`r {#small}
library(glue)
print(glue("Week has {length(1:7)} days"))
\`\`\`

\`\`\`r {#heavy}
library(dplyr)
print(summarise(group_by(tibble(kind = c('rain', 'rain', 'sun'), mm = c(3, 7, 0)), kind), total = sum(mm)))
\`\`\`

\`\`\`r {#missing}
library(arrow)
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run all', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Output of cell small', exact: true})).toContainText(
    'Week has 7 days',
    {timeout: LANGUAGE_LOAD_MS}
  );
  const heavy = page.getByRole('region', {name: 'Output of cell heavy', exact: true});
  await expect(heavy).toContainText('rain', {timeout: LANGUAGE_LOAD_MS});
  await expect(heavy).toContainText('10');
  await expect(page.getByRole('article', {name: 'Cell missing', exact: true})).toContainText(
    /Package `arrow` couldn't load from webR's build of CRAN\..*author.*browser-compatible/,
    {timeout: LANGUAGE_LOAD_MS}
  );
});

/*
 * Helpers.
 */

/** @sideEffect Opens a draft containing one Python cell. */
async function openPython(page: Page, source: string): Promise<void> {
  await openNotebookText(
    page,
    'python-packages.typerion.md',
    `---
typerion: 1
title: Python packages
---

\`\`\`python {#packages}
${source}
\`\`\`
`
  );
}

/** @sideEffect Replaces the Python cell's source through its editor. */
async function rewritePython(page: Page, source: string): Promise<void> {
  await page.locator('.cm-content[aria-label="Source of cell packages"]').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
}
