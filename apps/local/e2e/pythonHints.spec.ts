import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const HEADER = '---\ntyperion: 1\ntitle: Coffee sales\n---\n';
const FRAME_SOURCE =
  'import pandas as pd\ndf = pd.DataFrame({"coffee": ["Espresso", "Latte"], "sales": [12, 18]})\ndf.head()';

/*
 * Tests.
 */

test('an unshown df.head() tells the author how to show the table and the remedy works', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS);
  await openNotebookText(
    page,
    'coffee.typerion.md',
    HEADER + `\n\`\`\`python {#sales}\n${FRAME_SOURCE}\n\`\`\`\n`
  );
  const cell = page.getByRole('article', {name: 'Cell sales', exact: true});
  const output = page.getByRole('region', {name: 'Output of cell sales', exact: true});
  await cell.getByRole('button', {name: 'Run cell sales', exact: true}).click();
  await expect(output).toContainText('This data frame was not shown', {timeout: LANGUAGE_LOAD_MS});
  await expect(output).toContainText('from typerion.view import table');
  await expect(output).toContainText('table(df.head())');
  await expect(output.getByRole('table')).toHaveCount(0);

  const source = cell.getByRole('textbox', {name: 'Source of cell sales', exact: true});
  await source.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(
    FRAME_SOURCE.replace('df.head()', 'from typerion.view import table\ntable(df.head())')
  );
  await cell.getByRole('button', {name: 'Run cell sales', exact: true}).click();
  await expect(output).not.toContainText('This data frame was not shown');
  await expect(output.getByRole('table')).toContainText('Espresso');
  await expect(output.getByRole('table')).toContainText('Latte');
});

test('notebook magics offer one explanation and an action that preserves the Python below', async ({
  page
}) => {
  await openNotebookText(
    page,
    'magic.typerion.md',
    HEADER + '\n```python {#sales}\n%matplotlib inline\nprint(42)\n```\n'
  );
  const cell = page.getByRole('article', {name: 'Cell sales', exact: true});
  const problems = cell.getByRole('list', {name: 'Type errors'});
  await expect(problems.getByRole('listitem')).toHaveCount(1);
  await expect(problems).toContainText('Notebook magics are not Python');
  await expect(problems).toContainText('import packages by name');
  await problems.getByRole('button', {name: 'Remove notebook magic', exact: true}).click();
  await expect(cell.getByRole('textbox', {name: 'Source of cell sales', exact: true})).toHaveText(
    'print(42)'
  );
  await expect(problems).toHaveCount(0);
  await cell.getByRole('button', {name: 'Run cell sales', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Output of cell sales', exact: true})).toContainText('42', {
    timeout: LANGUAGE_LOAD_MS
  });
});
