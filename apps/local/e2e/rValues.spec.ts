import type {Page} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const HEADER = '---\ntyperion: 1\ntitle: R values\n---\n';

/*
 * Tests.
 */

test('values cross TypeScript to R and back with the types R ran', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  await openNotebookText(
    page,
    'r-roundtrip.typerion.md',
    HEADER +
      `
\`\`\`ts {#given}
export const planets = [{name: 'Mars', mass: 0.107}, {name: 'Venus', mass: 0.815}];
export const limit = 0.5;
\`\`\`

\`\`\`r {#heavy}
heavy <- subset(cell.given::planets, mass > cell.given::limit)
print(heavy$name)
#' @export
count <- nrow(heavy)
#' @export
sizes <- factor(c('small', 'big'))
\`\`\`

\`\`\`ts {#reader}
import {count, sizes} from 'cell:heavy';
const label: string = count;
const kinds: readonly ('small' | 'big')[] = sizes;
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run cell heavy', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Output of cell heavy', exact: true})).toContainText('Venus', {
    timeout: LANGUAGE_LOAD_MS
  });
  const problems = page
    .getByRole('article', {name: 'Cell reader', exact: true})
    .getByRole('list', {name: 'Type errors'});
  await expect(problems).toContainText("Type 'number' is not assignable to type 'string'", {
    timeout: LANGUAGE_LOAD_MS
  });
  await expect(problems.getByRole('listitem')).toHaveCount(1);
  await replaceSource(
    page,
    'reader',
    "import {count, sizes} from 'cell:heavy';\nconsole.log(count, sizes.join(','));"
  );
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Output of cell reader', exact: true})).toContainText(
    'small,big',
    {timeout: LANGUAGE_LOAD_MS}
  );
});

test('R data-frame columns type TypeScript readers and survive a draft reload', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  await openNotebookText(
    page,
    'r-frame.typerion.md',
    HEADER +
      `
\`\`\`r {#planets}
#' @export
rows <- data.frame(name = c('Mars', 'Venus'), mass = c(0.107, 0.815))
\`\`\`

\`\`\`ts {#reader}
import {rows} from 'cell:planets';
const names: readonly string[] = rows.map(row => row.name);
const masses: readonly string[] = rows.map(row => row.mass);
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run cell planets', exact: true}).click();
  const problems = page
    .getByRole('article', {name: 'Cell reader', exact: true})
    .getByRole('list', {name: 'Type errors'});
  await expect(problems).toContainText("Type 'number[]' is not assignable to type 'readonly string[]'", {
    timeout: LANGUAGE_LOAD_MS
  });
  await expect(problems.getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await waitForHydration(page);
  await expect(problems).toContainText("Type 'number[]' is not assignable to type 'readonly string[]'", {
    timeout: LANGUAGE_LOAD_MS
  });
  await expect(problems.getByRole('listitem')).toHaveCount(1);
  await replaceSource(
    page,
    'reader',
    "import {rows} from 'cell:planets';\nconsole.log(rows.map(row => row.name).join(','), rows.map(row => row.mass).join(','));"
  );
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  const output = page.getByRole('region', {name: 'Output of cell reader', exact: true});
  await expect(output).toContainText('Mars,Venus', {timeout: LANGUAGE_LOAD_MS});
  await expect(output).toContainText('0.107,0.815');
});

test('Python reads R values and checks their inferred vector type', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  await openNotebookText(
    page,
    'r-python.typerion.md',
    HEADER +
      `
\`\`\`r {#scores}
#' @export
scores <- c(1.5, 2.5)
\`\`\`

\`\`\`python {#reader}
from cell.scores import scores
print(sum(scores))
label: str = scores
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run cell scores', exact: true}).click();
  const problems = page
    .getByRole('article', {name: 'Cell reader', exact: true})
    .getByRole('list', {name: 'Type errors'});
  await expect(problems).toContainText('list[float]', {timeout: LANGUAGE_LOAD_MS});
  await replaceSource(page, 'reader', 'from cell.scores import scores\nprint(sum(scores))');
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Output of cell reader', exact: true})).toContainText('4.0', {
    timeout: LANGUAGE_LOAD_MS
  });
});

/*
 * Helpers.
 */

/** @sideEffect Replaces a cell's source through the live editor. */
async function replaceSource(page: Page, name: string, source: string): Promise<void> {
  await page.locator(`.cm-content[aria-label="Source of cell ${name}"]`).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
}
