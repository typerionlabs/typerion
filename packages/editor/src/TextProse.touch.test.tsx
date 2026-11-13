import '#/index.css';
import {computePointAlong, swipeFinger} from '@typerionlabs/ui/testing/pointer';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {TextProse} from '#/TextProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Constants.
 */

const PHONE = {width: 320, height: 900};
const LONG_WORD = '0123456789abcdef'.repeat(32);
const WIDE_FORMULA = String.raw`\text{${LONG_WORD}}`;
const LAST_INDENTED_QUOTE = 3;
const QUOTE_DEPTH = 6;

/*
 * Tests.
 */

test('long words, linked titles and inline code stay inside the narrowest phone', async () => {
  const source = `${LONG_WORD}\n\n[${LONG_WORD}](https://example.test/${LONG_WORD})\n\n\`${LONG_WORD}\``;
  const {prose} = await renderPhoneProse(source);

  expect(prose.scrollWidth).toBe(prose.clientWidth);
  expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);
});

test('quotes beyond the third level keep the third level text column', async () => {
  const source = Array.from({length: QUOTE_DEPTH}, (_, index) => {
    const level = index + 1;
    const prefix = '> '.repeat(level);
    return `${prefix}Quote level ${level}\n${prefix}`;
  }).join('\n\n');
  const {screen, prose} = await renderPhoneProse(source);
  const third = screen.getByText(`Quote level ${LAST_INDENTED_QUOTE}`).element();
  const deepest = screen.getByText(`Quote level ${QUOTE_DEPTH}`).element();

  expect(deepest.getBoundingClientRect().left).toBe(third.getBoundingClientRect().left);
  expect(prose.scrollWidth).toBe(prose.clientWidth);
  await page.screenshot();
});

test('a wide inline formula scrolls under a finger inside its paragraph or list item', async () => {
  const source = `A formula $${WIDE_FORMULA}$.\n\n- A list formula $${WIDE_FORMULA}$.`;
  const {screen, prose} = await renderPhoneProse(source);
  const blocks = [screen.getByRole('paragraph').element(), screen.getByRole('listitem').element()];

  for (const block of blocks) {
    await expect.poll(() => block.scrollWidth).toBeGreaterThan(block.clientWidth);
  }
  expect(prose.scrollWidth).toBe(prose.clientWidth);
  expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);

  for (const block of blocks) {
    block.scrollIntoView({block: 'center'});
    await swipeFinger(computePointAlong(block, 0.8), computePointAlong(block, 0.2));
    await expect.poll(() => block.scrollLeft).toBeGreaterThan(0);
  }
  await page.screenshot();
});

/*
 * Helpers.
 */

/** @sideEffect Resizes the viewport and mounts prepared reader prose. */
async function renderPhoneProse(source: string) {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(previous.width, previous.height));
  const prepared = await renderTextTemplate(source);
  const screen = await render(<TextProse source={source} prepared={prepared} mode="article" />);
  const prose = screen.container.querySelector('[data-text-prose]');
  if (prose === null) {
    throw new Error('The prepared prose did not render.');
  }
  return {screen, prose};
}
