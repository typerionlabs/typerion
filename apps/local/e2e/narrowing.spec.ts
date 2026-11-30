import type {Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

/** The page's layouts at one width. */
type Layouts = {
  readonly cells: 'split' | 'stacked';
  readonly sidebar: 'column' | 'hidden';
};

/*
 * Constants.
 */

const WIDEST = 1400;
const NARROWEST = 320;
const STEP = 20;
const HEIGHT = 900;

/** The order each layout gives way in as the window narrows. None comes back on the way down. */
const ORDERS: {readonly [Key in keyof Layouts]: readonly Layouts[Key][]} = {
  cells: ['split', 'stacked'],
  sidebar: ['column', 'hidden']
};

const NOTEBOOK = `---
typerion: 1
title: Narrowing
---

\`\`\`ts {#first}
export const first = 1;
\`\`\`

\`\`\`ts {#second}
import {first} from 'cell:first';

export const second = first + 1;
\`\`\`
`;

/*
 * Tests.
 */

for (const sidebar of ['open', 'closed'] as const) {
  test(`narrowing the editor with the sidebar ${sidebar} changes each layout once`, async ({page}) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({width: WIDEST, height: HEIGHT});
    await openNotebookText(page, 'narrowing.typerion.md', NOTEBOOK);
    await expect(page.getByRole('navigation', {name: 'Your notebooks', exact: true})).toBeVisible();
    if (sidebar === 'closed') {
      await page.getByRole('button', {name: 'Hide sidebar', exact: true}).click();
    }
    await expect(page.locator('.cm-content[aria-label="Source of cell first"]')).toBeVisible();
    const first = await readLayouts(page);
    expect(first.cells).toBe('split');
    expect(first.sidebar).toBe(sidebar === 'open' ? 'column' : 'hidden');
    expect(await sweep(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

/*
 * Helpers.
 */

/**
 * Narrows the window from `WIDEST` to `NARROWEST` and returns each layout that changed out of its order,
 * or back, with the widths it changed at.
 * @sideEffect Resizes the page.
 */
async function sweep(page: Page): Promise<readonly string[]> {
  const widths = Array.from({length: (WIDEST - NARROWEST) / STEP + 1}, (_, index) => WIDEST - index * STEP);
  const seen: {width: number; layouts: Layouts}[] = [];
  for (const width of widths) {
    await page.setViewportSize({width, height: HEIGHT});
    seen.push({width, layouts: await readLayouts(page)});
  }
  const keys = ['cells', 'sidebar'] as const;
  return keys.flatMap(key => {
    const order: readonly string[] = ORDERS[key];
    const changes = seen.flatMap((step, index) => {
      const before = seen[index - 1];
      return before === undefined || before.layouts[key] === step.layouts[key]
        ? []
        : [{from: before.layouts[key], to: step.layouts[key], width: step.width}];
    });
    const isForward = changes.every(change => order.indexOf(change.to) > order.indexOf(change.from));
    return isForward
      ? []
      : [`${key}: ${changes.map(change => `${change.from} → ${change.to} at ${change.width}`).join(', ')}`];
  });
}

/** The page's layouts once the resize has laid out. */
async function readLayouts(page: Page): Promise<Layouts> {
  return page.evaluate(
    () =>
      new Promise<Layouts>(resolve => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const cell = document.querySelector('#cell-first');
            const source = cell?.querySelector('[data-cell-editor]');
            const output = cell?.querySelector('[aria-label="Output of cell first"]');
            if (source === undefined || source === null || output === undefined || output === null) {
              throw new Error('The first cell needs its source and output to measure the layout.');
            }
            const sourceBox = source.getBoundingClientRect();
            const outputBox = output.getBoundingClientRect();
            const column = document.querySelector('nav[aria-label="Your notebooks"]');
            // A fixed peek panel can keep its dimensions without occupying a sidebar column.
            const isColumn =
              column !== null &&
              column.checkVisibility({visibilityProperty: true}) &&
              getComputedStyle(column).position !== 'fixed';
            resolve({
              cells: outputBox.x >= sourceBox.right ? 'split' : 'stacked',
              sidebar: isColumn ? 'column' : 'hidden'
            });
          })
        );
      })
  );
}
