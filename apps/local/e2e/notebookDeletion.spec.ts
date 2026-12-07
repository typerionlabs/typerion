import {openNotebookText, openSidebar} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

const NOTEBOOK = `---
typerion: 1
title: Keyboard draft
---

\`\`\`typescript {#answer}
export const answer = 42;
\`\`\`
`;

for (const entry of ['title', 'row', 'hidden sidebar'] as const) {
  test(`deleting the open draft from ${entry} focuses the home New notebook action`, async ({page}, info) => {
    await openNotebookText(page, 'keyboard.typerion.md', NOTEBOOK);
    if (entry === 'hidden sidebar') {
      await openSidebar(page);
      await page.getByRole('button', {name: 'Hide sidebar', exact: true}).press('Enter');
      await expect(page.getByRole('button', {name: 'Show sidebar', exact: true})).toBeFocused();
    }
    const trigger =
      entry === 'row'
        ? (await openSidebar(page)).getByRole('button', {name: 'More for Keyboard draft', exact: true})
        : page.getByRole('button', {name: 'Keyboard draft', exact: true});
    // The pending page's bar holds its controls disabled until the editor arrives.
    await expect(trigger).toBeEnabled();
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', {name: 'Delete…', exact: true})).toBeVisible();
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitem', {name: 'Delete…', exact: true})).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('alertdialog', {name: 'Delete this notebook?', exact: true});
    await expect(dialog.getByRole('button', {name: 'Keep it', exact: true})).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', {name: 'Delete', exact: true})).toBeFocused();
    await page.screenshot({path: info.outputPath('delete-before.png')});
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/');
    const next = page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true});
    await expect(next).toBeFocused();
    await expect(dialog).toBeHidden();
    await page.screenshot({path: info.outputPath('delete-after.png')});
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/drafts\/[a-z2-7]+\/edit$/);
    await expect(page.getByRole('textbox', {name: 'Source of cell cell-1', exact: true})).toBeFocused();
  });
}
