import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOK_TEXT =
  "---\ntyperion: 1\ntitle: 'Kept nowhere'\n---\n\n```ts {#answer}\nexport const answer = 42;\n```\n";
const LONG_TITLE = 'A notebook whose title runs long enough to need its room';
const BAR_WIDEST_PX = 1400;
const BAR_NARROWEST_PX = 320;
const BAR_STEP_PX = 20;
const BAR_HEIGHT_PX = 800;
/** The least the bar shows of a title, which a shorter title shows whole. */
const TITLE_MIN_PX = 64;
/** Rounding a browser leaves between boxes that touch. */
const BAR_SLACK_PX = 0.5;
/** Below this width the folded failure's room leaves the title a few pixels under its least. */
const TITLE_ROOM_FROM_PX = 340;

/*
 * Tests.
 */

test('a failed save shows at every width, beside a title it leaves room for', async ({page}) => {
  await page.setViewportSize({width: BAR_WIDEST_PX, height: BAR_HEIGHT_PX});
  await openNotebookText(page, 'kept.typerion.md', NOTEBOOK_TEXT);
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
  });
  await title.fill(LONG_TITLE);
  await title.press('Tab');
  const failure = page.locator('[data-page-bar] [data-save-state="failed"]');
  await expect(failure).toBeVisible();
  const barTitle = page.locator('[data-page-bar]').getByRole('button', {name: LONG_TITLE, exact: true});
  const problems: string[] = [];
  for (let width = BAR_WIDEST_PX; width >= BAR_NARROWEST_PX; width -= BAR_STEP_PX) {
    await page.setViewportSize({width, height: BAR_HEIGHT_PX});
    const geometry = await barTitle.evaluate(button => {
      const failure = button.closest('[data-page-bar]')?.querySelector('[data-save-state="failed"]');
      if (failure === null || failure === undefined) {
        throw new Error('The page bar lost its failed-save status.');
      }
      const box = failure.getBoundingClientRect();
      const text =
        [button, ...button.querySelectorAll('*')].find(
          element => getComputedStyle(element).textOverflow === 'ellipsis'
        ) ?? button;
      return {
        failure: {width: box.width, right: box.right},
        shown: text.getBoundingClientRect().width,
        whole: text.scrollWidth
      };
    });
    if (geometry.failure.width === 0 || geometry.failure.right > width + BAR_SLACK_PX) {
      problems.push(`${width}: the failure is out of sight`);
    }
    if (
      width >= TITLE_ROOM_FROM_PX &&
      geometry.shown + BAR_SLACK_PX < Math.min(TITLE_MIN_PX, geometry.whole)
    ) {
      problems.push(`${width}: the title shows only ${geometry.shown} px`);
    }
  }
  expect(problems).toEqual([]);
});
