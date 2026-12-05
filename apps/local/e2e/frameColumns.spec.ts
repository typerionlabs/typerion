import type {Page} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: Frame completion
---

\`\`\`r {#frames}
#' @export
planets <- data.frame(mass = 1, check.names = FALSE)
print("Ready")
\`\`\`

\`\`\`r {#use}
print("Use")
\`\`\`
`;

/*
 * Tests.
 */

test('last-run columns complete R pipes, quoted access and another cell without executing edits', async ({
  page
}, testInfo) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  await openNotebookText(page, 'frame-columns.typerion.md', NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell frames', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Output of cell frames', exact: true})).toContainText(
    'Ready',
    {
      timeout: LANGUAGE_LOAD_MS
    }
  );
  await replaceSource(page, 'frames', 'planets %>% select(ma');
  const mass = page.getByRole('option', {name: /^mass/});
  await expect(mass).toBeVisible();
  await mass.click();
  await expect(page.locator('.cm-content[aria-label="Source of cell frames"]')).toContainText(
    'planets %>% select(mass'
  );
  await replaceSource(page, 'use', 'cell.frames::planets[["ma');
  await expect(mass).toBeVisible();
  await mass.click();
  await expect(page.locator('.cm-content[aria-label="Source of cell use"]')).toContainText(
    'cell.frames::planets[["mass'
  );
  await replaceSource(page, 'frames', 'mtcars %>% select(mp');
  await expect(page.getByRole('option', {name: /^mpg/})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('r-columns.png')});
});

test('pandas and Polars last-run schemas complete local and imported frames, including empty frames', async ({
  page
}, testInfo) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  await openNotebookText(
    page,
    'python-frame-columns.typerion.md',
    `---
typerion: 1
title: Python columns
---

\`\`\`python {#frames}
import pandas as pd
import polars as pl
df = pd.DataFrame({"mass": [], "total mass": []})
other = pl.DataFrame({"moons": [2]})
__all__ = ["df", "other"]
print("Ready")
\`\`\`

\`\`\`python {#use}
print("Use")
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run cell frames', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Output of cell frames', exact: true})).toContainText(
    'Ready',
    {timeout: LANGUAGE_LOAD_MS}
  );
  await replaceSource(page, 'frames', 'df = ""\ndf.upp');
  const upper = page.getByRole('option', {name: /^upper/});
  await expect(upper).toBeVisible();
  await upper.click();
  await expect
    .poll(() => page.locator('.cm-content[aria-label="Source of cell frames"]').innerText())
    .toBe('df = ""\ndf.upper');
  await replaceSource(page, 'frames', 'df["ma');
  const mass = page.getByRole('option', {name: /^mass/});
  await expect(mass).toBeVisible();
  await mass.click();
  await expect(page.locator('.cm-content[aria-label="Source of cell frames"]')).toHaveText('df["mass');
  await replaceSource(page, 'use', 'from cell.frames import df as planets\nplanets.sort_values("ma');
  await expect(mass).toBeVisible();
  await mass.click();
  await expect(page.locator('.cm-content[aria-label="Source of cell use"]')).toContainText(
    'planets.sort_values("mass'
  );
  await replaceSource(page, 'frames', 'other.select(pl.col("mo');
  await expect(page.getByRole('option', {name: /^moons/})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('python-columns.png')});
});

test('Lua rows complete runtime columns through selected and module imports without running edits', async ({
  page
}, testInfo) => {
  await openNotebookText(
    page,
    'lua-columns.typerion.md',
    `---
typerion: 1
title: Lua columns
---

\`\`\`lua {#frames}
local key = table.concat({"orbital", "period"}, "_")
print("Ready")
return {rows = {{[key] = 687, ["total mass"] = 2}}}
\`\`\`

\`\`\`lua {#use}
local data = require("cell.frames")
print("Use")
return {count = #data.rows}
\`\`\`
`
  );
  await expect(page.getByRole('region', {name: 'Output of cell frames', exact: true})).toContainText('Ready');
  await replaceSource(page, 'use', 'local rows = require("cell.frames").rows\nlocal value = rows[1].orb');
  const period = page.getByRole('option', {name: /^orbital_period/});
  await expect(period).toBeVisible();
  await expect(period).toContainText('Column · last run');
  await period.click();
  await expect(page.locator('.cm-content[aria-label="Source of cell use"]')).toContainText(
    'local value = rows[1].orbital_period'
  );
  await replaceSource(page, 'use', 'local data = require("cell.frames")\nlocal value = data.rows[1]["total');
  const mass = page.getByRole('option', {name: /^total mass/});
  await expect(mass).toBeVisible();
  await mass.click();
  await expect(page.locator('.cm-content[aria-label="Source of cell use"]')).toContainText(
    'data.rows[1]["total mass'
  );
  await expect(page.getByRole('region', {name: 'Output of cell use', exact: true})).toContainText('Use');
  await page.screenshot({path: testInfo.outputPath('lua-columns.png')});
});

/*
 * Helpers.
 */

/** @sideEffect Replaces source through the editor and explicitly requests its completions. */
async function replaceSource(page: Page, cellName: string, source: string): Promise<void> {
  await page.locator(`.cm-content[aria-label="Source of cell ${cellName}"]`).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
  await page.keyboard.press('Control+Space');
}
