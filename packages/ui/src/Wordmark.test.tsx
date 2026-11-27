import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {Link} from '#/Link.tsx';
import {Wordmark} from '#/Wordmark.tsx';

/*
 * Constants.
 */

const SIZES = ['compact', 'title', 'notice'] as const;
const WIDTHS = [1440, 320] as const;
const HEIGHT = 900;
const MAX_DRIFT_PX = 0.1;
const TEXT_SCALES = [1, 2] as const;

/*
 * Tests.
 */

test.each(SIZES)(
  'the %s lockup holds its final width through font reselection and enlarged text',
  async size => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    onTestFinished(() => page.viewport(previous.width, previous.height));
    const screen = await render(<Wordmark size={size} />);
    const lockup = screen.getByRole('img', {name: 'Typerion'}).element();
    const text = lockup.querySelector('span')!;
    await document.fonts.load('24px Michroma', 'TYPERION');
    for (const width of WIDTHS) {
      await page.viewport(width, HEIGHT);
      lockup.style.fontSize = '';
      const fontSize = Number.parseFloat(getComputedStyle(lockup).fontSize);
      for (const scale of TEXT_SCALES) {
        lockup.style.fontSize = String(fontSize * scale) + 'px';
        lockup.style.fontFamily = "'Michroma'";
        const finalBox = lockup.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(text);
        expect(
          Math.abs(text.getBoundingClientRect().width - range.getBoundingClientRect().width)
        ).toBeLessThanOrEqual(MAX_DRIFT_PX);
        lockup.style.fontFamily = "'Michroma Fallback Arial'";
        expect(lockup.getBoundingClientRect().width).toBe(finalBox.width);
        expect(lockup.getBoundingClientRect().height).toBe(finalBox.height);
      }
    }
  }
);

test('the lockup names a caller-owned link once and passes axe', async () => {
  const screen = await render(
    <Link href="/">
      <Wordmark />
    </Link>
  );
  await expect.element(screen.getByRole('link', {name: 'Typerion', exact: true})).toBeVisible();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
