import type {Locator} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

test('a Pint cell stays checkable across invalid and corrected edits', async ({page}) => {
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
  await expect(page.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
  const source = page.locator('.cm-content[aria-label="Source of cell units"]');
  await replaceSource(source, 'volume: int = "one cup"\n__all__ = ["volume"]\n');
  const errors = page
    .getByRole('article', {name: 'Cell units', exact: true})
    .getByRole('list', {name: 'Type errors'});
  await expect(errors).toContainText('invalid-assignment');
  await replaceSource(source, 'volume: str = "one cup"\n__all__ = ["volume"]\n');
  await expect(page.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
});

test('a cold pandas plotting cell keeps its diagnostics and shared-value definitions', async ({page}) => {
  await openNotebookText(
    page,
    'plot-checking.typerion.md',
    `---
typerion: 1
title: Plot checking
---

\`\`\`csv {#days key=day set=kind}
day,high,rain,kind
2025-01-01,7.2,1.4,wet
2025-01-02,7.1,2.4,wet
2025-01-03,8.1,0.0,clear
\`\`\`

\`\`\`python {#months}
import pandas as pd
import matplotlib.pyplot as plt
from cell.days import rows
from typerion.view import chart

days = pd.DataFrame(rows)
days['month'] = pd.to_datetime(days['day']).dt.month_name()
totals = days.groupby('month', sort=False)['rain'].sum().nlargest(3).round(1)
wettest = {month: float(rain) for month, rain in totals.items()}
figure, axes = plt.subplots(figsize=(7, 3))
totals.plot.barh(ax=axes)
axes.invert_yaxis()
axes.set_xlabel('Rainfall (mm)')
axes.set_title("Seattle's three wettest months")
figure.tight_layout()
chart(figure, alt="Seattle's three wettest months, rainfall in millimeters")
__all__ = ['wettest']
\`\`\`
`
  );
  const cell = page.getByRole('article', {name: 'Cell months', exact: true});
  await expect(page.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
  await expect(page.getByRole('status').filter({hasText: 'The type checker crashed:'})).toHaveCount(0);
  const source = cell.getByRole('textbox', {name: 'Source of cell months', exact: true});
  await source.click();
  await source.press('ControlOrMeta+End');
  await source.pressSequentially("\nbad: int = 'wrong'\n");
  await expect(cell.getByRole('list', {name: 'Type errors'})).toContainText('invalid-assignment');
  await replaceSource(source, 'value: int = 42\n__all__ = ["value"]\n');
  await expect(page.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
});

test('the editor shows the pandas findings a publish enforces and accepts label indexing', async ({page}) => {
  await openNotebookText(
    page,
    'pandas-checking.typerion.md',
    `---
typerion: 1
title: Pandas checking
---

\`\`\`python {#growth}
import pandas as pd

frame = pd.DataFrame({'year': [2023, 2024], 'ppm': [2.5, 3.4]})
peak = frame.loc[frame['ppm'].idxmax()]
peak_year = int(peak['year'])
__all__ = ['peak_year']
\`\`\`

<!-- cell note -->
The largest jump came in \${cell.growth.peak_year}.
`
  );
  const cell = page.getByRole('article', {name: 'Cell growth', exact: true});
  await expect(page.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
  const source = cell.getByRole('textbox', {name: 'Source of cell growth', exact: true});
  const original = await source.innerText();
  await source.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(original.replace('pd.DataFrame', 'pd.DataFram'));
  await expect(cell.getByRole('list', {name: 'Type errors'})).toContainText('DataFram');
});

test('a deep Python cell leaves neighboring diagnostics available and recovers after editing', async ({
  page
}) => {
  const attributeDepth = 256;
  await openNotebookText(
    page,
    'deep-checking.typerion.md',
    `---
typerion: 1
title: Deep checking
---

\`\`\`python {#deep}
import pandas as pd
value = pd${'.unknown'.repeat(attributeDepth)}
__all__ = ['value']
\`\`\`

\`\`\`python {#neighbor}
value: int = 'wrong'
__all__ = ['value']
\`\`\`
`
  );
  const deep = page.getByRole('article', {name: 'Cell deep', exact: true});
  const neighbor = page.getByRole('article', {name: 'Cell neighbor', exact: true});
  await expect(neighbor.getByRole('list', {name: 'Type errors'})).toContainText('invalid-assignment');
  await expect(page.getByRole('status').filter({hasText: 'The type checker crashed:'})).toHaveCount(0);
  const source = deep.getByRole('textbox', {name: 'Source of cell deep', exact: true});
  await replaceSource(source, 'value: int = 42\n__all__ = ["value"]\n');
  await expect(deep.getByRole('list', {name: 'Type errors'})).toHaveCount(0);
  await expect(neighbor.getByRole('list', {name: 'Type errors'})).toContainText('invalid-assignment');
});

/*
 * Helpers.
 */

/** @sideEffect Replaces the source through native key events in each engine. */
async function replaceSource(source: Locator, text: string): Promise<void> {
  await source.click();
  await source.press('ControlOrMeta+A');
  await source.pressSequentially(text);
  await expect(source).toHaveText(text, {useInnerText: true});
}
