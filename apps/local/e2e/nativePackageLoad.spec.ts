import {expect, test} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';

/*
 * Constants.
 */

const WHEEL_URL = '**/humanize-4.15.0-py3-none-any.whl';
const R_ARCHIVE_URL = 'https://repo.r-wasm.org/bin/emscripten/contrib/4.6/glue_*.tgz';
const PYTHON_NOTEBOOK = `---
typerion: 1
title: Wheel recovery
---

\`\`\`python {#amount}
import humanize
print(humanize.intcomma(1234))
\`\`\`

\`\`\`toml {.lock}
[pypi]
humanize = {version = "4.15.0", sha256 = "b1186eb9f5a9749cd9cb8565aee77919dd7c8d076161cf44d70e59e3301e1769"}
\`\`\`
`;
const R_NOTEBOOK = `---
typerion: 1
title: Archive recovery
---

\`\`\`r {#amount}
library(glue)
print(glue("Amount: {1234 + 1}"))
\`\`\`
`;

/*
 * Tests.
 */

test('a refused wheel names its pinned package, and the cell runs when downloads return', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  const network = {downloads: 0, isRestored: false};
  await page.route(WHEEL_URL, async route => {
    network.downloads += 1;
    // The checker reads the first wheel before the runtime installs it independently.
    if (network.downloads === 1 || network.isRestored) {
      await route.continue();
      return;
    }
    await route.fulfill({status: 403});
  });
  await openNotebookText(page, 'wheel.typerion.md', PYTHON_NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell amount', exact: true}).click();
  const output = page.getByRole('region', {name: 'Output of cell amount', exact: true});
  await expect(output).toContainText("Package `humanize@4.15.0` couldn't load from PyPI.", {
    timeout: LANGUAGE_LOAD_MS
  });
  await expect(output).toContainText('403');
  await expect(output).toContainText('run the cell again');
  network.isRestored = true;
  await page.getByRole('button', {name: 'Run cell amount', exact: true}).click();
  await expect(output).toContainText('1,234', {timeout: LANGUAGE_LOAD_MS});
  await expect(output).not.toContainText('403');
});

test('a refused R archive names its package and version, and rerunning recovers', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  const network = {isRestored: false};
  await page.route(R_ARCHIVE_URL, async route => {
    if (network.isRestored) {
      await route.continue();
      return;
    }
    await route.fulfill({status: 403});
  });
  await openNotebookText(page, 'archive.typerion.md', R_NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell amount', exact: true}).click();
  const output = page.getByRole('region', {name: 'Output of cell amount', exact: true});
  await expect(output).toContainText(/Package `glue@[\d.]+` couldn't load from webR's build of CRAN\./, {
    timeout: LANGUAGE_LOAD_MS
  });
  await expect(output).toContainText('403');
  await expect(output).toContainText('run the cell again');
  network.isRestored = true;
  await page.getByRole('button', {name: 'Run cell amount', exact: true}).click();
  await expect(output).toContainText('Amount: 1235', {timeout: LANGUAGE_LOAD_MS});
  await expect(output).not.toContainText('403');
});
