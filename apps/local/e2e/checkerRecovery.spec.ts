import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

test('editing away a native checker failure restores diagnostics', async ({page}) => {
  await openNotebookText(
    page,
    'native-checker.typerion.md',
    `---
typerion: 1
title: Native checker recovery
---

\`\`\`python {#units}
import pint
units = pint.UnitRegistry()
bottle = 0.8 * units.litre
volume = f'{bottle.to(units.cup).magnitude:.1f} cups'
__all__ = ['volume']
\`\`\`
`
  );
  // Pint's typed package graph can exhaust WebKit's native stack.
  const status = page.getByRole('status').filter({hasText: /No type errors|The type checker crashed:/});
  await expect(status).toBeVisible();
  const source = page.locator('.cm-content[aria-label="Source of cell units"]');
  await source.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('volume: int = "one cup"\n__all__ = ["volume"]\n');
  const errors = page
    .getByRole('article', {name: 'Cell units', exact: true})
    .getByRole('list', {name: 'Type errors'});
  await expect(errors).toContainText('invalid-assignment');
  await source.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('volume: str = "one cup"\n__all__ = ["volume"]\n');
  await expect(page.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
});
