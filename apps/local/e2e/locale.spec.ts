import type {Page} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const RERUN_MS = 30_000;

const LOCALES = ['en-US', 'de-DE', 'en-GB', 'ja-JP'] as const;

const WEEK_START_BY_LOCALE: Readonly<Record<(typeof LOCALES)[number], string>> = {
  'en-US': 'S',
  'de-DE': 'M',
  'en-GB': 'M',
  'ja-JP': '日'
};

/** Compare date values without invisible isolates or spacing between React Aria's segments. */
const DATE_SPACING = /[⁦-⁩\s]/g;

const DATES = `---
typerion: 1
title: Dates
summary: A day and a time a reader picks.
---

\`\`\`ts {#when}
import {date, datetime} from 'typerion:input';
export const week = date({label: 'Week of', value: new Date(Date.UTC(2026, 9, 26))});
export const reminder = datetime({label: 'Reminder', value: new Date(Date.UTC(2026, 9, 29, 9)), timeZone: 'UTC'});
\`\`\`
`;

const GOAL = `---
typerion: 1
title: Goal
summary: A number a reader types, read by every language.
---

\`\`\`ts {#entry}
import {number} from 'typerion:input';
export const goalControl = number({label: 'Daily goal', value: 10});
export const goal = goalControl.get();
\`\`\`

\`\`\`ts {#typescript}
import {goal} from 'cell:entry';
export const seen = goal;
export const doubled = goal * 2;
\`\`\`

\`\`\`py {#python}
from cell.entry import goal
seen = goal
doubled = goal * 2
__all__ = ['seen', 'doubled']
\`\`\`

\`\`\`r {#r}
#' @export
seen <- cell.entry::goal
#' @export
doubled <- cell.entry::goal * 2
\`\`\`
`;

const CONSUMERS = ['typescript', 'python', 'r'] as const;

/*
 * Tests.
 */

for (const locale of LOCALES) {
  test.describe(locale, () => {
    test.use({locale, timezoneId: 'UTC'});

    test(`a day, a time and the week follow ${locale}`, async ({page}) => {
      await openNotebookText(page, 'dates.typerion.md', DATES);
      const expected = await page.evaluate(
        tag => ({
          day: new Intl.DateTimeFormat(tag, {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            timeZone: 'UTC'
          }).format(Date.UTC(2026, 9, 26)),
          time: new Intl.DateTimeFormat(tag, {hour: 'numeric', minute: '2-digit', timeZone: 'UTC'}).format(
            Date.UTC(2026, 9, 29, 9)
          )
        }),
        locale
      );

      const day = page.getByRole('group', {name: 'Week of', exact: true});
      await expect(day.getByRole('spinbutton').first()).toBeVisible({timeout: RERUN_MS});
      expect(normalize(await day.innerText())).toBe(normalize(expected.day));
      const reminder = page.getByRole('group', {name: 'Reminder', exact: true});
      await expect(reminder.getByRole('spinbutton').first()).toBeVisible({timeout: RERUN_MS});
      expect(normalize(await reminder.innerText())).toContain(normalize(expected.time));

      await day.getByRole('button').click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('grid').locator('thead th').first()).toHaveText(
        WEEK_START_BY_LOCALE[locale]
      );
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });
  });
}

test.describe('de-DE', () => {
  test.use({locale: 'de-DE'});

  test('25,5 stays localized while TypeScript, Python and R read the number 25.5', async ({page}) => {
    test.setTimeout(LANGUAGE_LOAD_MS * 2);
    await openNotebookText(page, 'goal.typerion.md', GOAL);
    // Opening a draft runs it. Wait for real native exports rather than restarting those loads.
    for (const cellName of CONSUMERS) {
      await expect(readExport(page, cellName, 'seen')).toHaveAccessibleName('seen = 10', {
        timeout: LANGUAGE_LOAD_MS
      });
    }

    const goal = page.getByRole('textbox', {name: 'Daily goal, typed', exact: true});
    await goal.fill('25,5');
    await goal.press('Enter');

    for (const cellName of CONSUMERS) {
      await expect(readExport(page, cellName, 'seen')).toHaveAccessibleName('seen = 25.5', {
        timeout: RERUN_MS
      });
      await expect(readExport(page, cellName, 'doubled')).toHaveAccessibleName('doubled = 51');
    }
    await expect(goal).toHaveValue('25,5');
  });
});

/*
 * Helpers.
 */

/**
 * A value's row, named by its key and its value, as a row reads both at rest and in the tree. Only the
 * row in view counts: the tree's rows exist, hidden, for a moment before they replace the resting ones.
 */
function readExport(page: Page, cellName: string, exportName: string) {
  return page
    .getByRole('article', {name: `Cell ${cellName}`, exact: true})
    .getByRole('group', {name: 'Exports', exact: true})
    .getByLabel(new RegExp(`^${exportName} = `))
    .filter({visible: true});
}

function normalize(text: string): string {
  return text.replace(DATE_SPACING, '');
}
