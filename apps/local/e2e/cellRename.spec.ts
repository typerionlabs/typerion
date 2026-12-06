import type {Page} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/**
 * A Python frame read by SQL, whose rows a TypeScript cell and a text cell read in turn, and a random
 * Python value that only the text cell reads, which a run would change.
 */
const NOTEBOOK = `---
typerion: 1
title: Renamed cells
---

\`\`\`py {#selection}
import pandas as pd
from typerion.input import slider

limit = slider(min=1, max=5, value=2, step=1, label='Limit')
selected = pd.DataFrame({'n': list(range(int(limit)))})
__all__ = ['limit', 'selected']
\`\`\`

\`\`\`sql {#stats}
select count(*)::integer as picked from cell.selection.selected
\`\`\`

\`\`\`ts {#label}
import {rows} from 'cell:stats';

export const line = \`Picked \${rows[0]?.picked}\`;
\`\`\`

\`\`\`py {#draw}
import random

token = repr(random.random())
__all__ = ['token']
\`\`\`

<!-- cell note -->
The text reads \${cell.label.line}.

<!-- cell drawn -->
The draw is \${cell.draw.token}.
`;

/** The text cell's shown sentence, with the random value it read. */
const DRAWN = /The draw is 0\.\d+/;

/*
 * Tests.
 */

test('renamed readers and inputs keep updating as their inputs change, with no code-changed output', async ({
  page
}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  await openNotebookText(page, 'renamed.typerion.md', NOTEBOOK);
  const note = page.getByRole('article', {name: 'Cell note'});
  await expect(note).toContainText('The text reads Picked 2.', {timeout: LANGUAGE_LOAD_MS});

  await renameCell(page, 'stats', 'summary');
  await expect(page.getByRole('article', {name: 'Cell label'})).toContainText("'cell:summary'");
  await expect(note).toContainText('The text reads Picked 2.');
  await expect(page.getByText('Code changed')).toHaveCount(0);
  await moveLimit(page, 'ArrowRight');
  await expect(note).toContainText('The text reads Picked 3.');
  await expect(page.getByRole('article', {name: 'Cell summary'})).toContainText('3');

  await renameCell(page, 'selection', 'picks');
  await expect(page.getByRole('article', {name: 'Cell summary'})).toContainText('cell.picks.selected');
  await expect(note).toContainText('The text reads Picked 3.');
  await expect(page.getByText('Code changed')).toHaveCount(0);
  await moveLimit(page, 'ArrowRight');
  await expect(note).toContainText('The text reads Picked 4.');
  await expect(page.getByText('Code changed')).toHaveCount(0);
});

test('a rename runs nothing, so a random value and the text that reads it stay as they were', async ({
  page
}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  await openNotebookText(page, 'renamed-draw.typerion.md', NOTEBOOK);
  const drawn = page.getByRole('article', {name: 'Cell drawn'});
  await expect(drawn).toContainText(DRAWN, {timeout: LANGUAGE_LOAD_MS});
  const before = DRAWN.exec(await drawn.innerText())?.[0];

  await renameCell(page, 'draw', 'between');
  await renameCell(page, 'between', 'token-source');
  await expect(page.getByText('Code changed')).toHaveCount(0);
  await moveLimit(page, 'ArrowRight');
  await expect(page.getByRole('article', {name: 'Cell note'})).toContainText('The text reads Picked 3.');
  expect(DRAWN.exec(await drawn.innerText())?.[0]).toBe(before);
});

/*
 * Helpers.
 */

/** @sideEffect Renames a cell from its header, as an author does. */
async function renameCell(page: Page, from: string, to: string): Promise<void> {
  const cell = page.getByRole('article', {name: `Cell ${from}`});
  await cell.getByRole('button', {name: from, exact: true}).click();
  const field = page.getByRole('textbox', {name: 'Cell name', exact: true});
  await field.fill(to);
  await field.press('Enter');
  await expect(page.getByRole('article', {name: `Cell ${to}`})).toBeVisible();
}

/** @sideEffect Moves the Limit slider one step. */
async function moveLimit(page: Page, key: 'ArrowRight'): Promise<void> {
  await page.getByRole('slider', {name: 'Limit'}).press(key);
}
