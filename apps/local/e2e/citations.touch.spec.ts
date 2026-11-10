import {expect, test} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';

/*
 * Constants.
 */

const NEAR_MISS_PX = 4;
const STABLE_FRAMES = 4;
const FIRST_ENTRY = '@misc{paper, title={First entry}, year={2024}}';
const SECOND_ENTRY = '@misc{other, title={Second entry}, year={2025}}';
const REFERENCES = `${FIRST_ENTRY}\n${SECOND_ENTRY}`;
const NOTEBOOK = `---
typerion: 1
title: Adjacent citations
summary: Native inline target ownership.
---

\`\`\`ts {#ready}
export const answer = 42;
\`\`\`

<!-- cell text -->
See [@paper][@other]. Live \${cell.ready.answer}.

A note[^n].

[^n]: Exact authored navigation.

\`\`\`bibtex {.references}
${REFERENCES}
\`\`\`
`;

/*
 * Tests.
 */

test('off-glyph taps keep adjacent citations separate when the browser adjusts a touch target', async ({
  page
}) => {
  await gotoHydrated(page, '/');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('region', {name: 'Open notebook', exact: true}).locator('label[for]').click();
  const picker = await choosing;
  await picker.setFiles({
    name: 'citations.typerion.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(NOTEBOOK)
  });
  await expect(page).toHaveURL(/\/drafts\/[a-z2-7]+\/edit$/);
  await expect(page.getByRole('article', {name: 'Cell text'})).toContainText('Live 42.');
  const sources = page.getByRole('textbox', {name: 'Notebook sources', exact: true});
  await expect(sources).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const address = page.url();
  const historyLength = await page.evaluate(() => history.length);

  for (const [key, entry] of [
    ['paper', FIRST_ENTRY],
    ['other', SECOND_ENTRY]
  ] as const) {
    const citation = page.locator(`a.citation[data-citation-key="${key}"]`);
    const point = await citation.evaluate(
      async (link, {miss, frames}) => {
        const paragraph = link.closest('p');
        if (paragraph === null) {
          throw new Error('The citation has no prose paragraph.');
        }
        paragraph.scrollIntoView({block: 'center', behavior: 'instant'});
        for (let frame = 0; frame < frames; frame += 1) {
          await new Promise(requestAnimationFrame);
        }
        const box = link.getBoundingClientRect();
        const block = paragraph.getBoundingClientRect();
        return {
          x: Math.round(box.left + box.width / 2),
          y: Math.round(Math.max(box.bottom, block.bottom) + miss)
        };
      },
      {miss: NEAR_MISS_PX, frames: STABLE_FRAMES}
    );
    await page.touchscreen.tap(point.x, point.y);
    await expect(sources).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe(entry);
    await expect(
      page.getByRole('status').filter({hasText: `Source ${key} selected in Sources.`})
    ).toBeVisible();
    expect(page.url()).toBe(address);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    expect(
      await sources.evaluate(element =>
        [...element.querySelectorAll('.cm-line')].map(line => line.textContent).join('\n')
      )
    ).toBe(REFERENCES);
  }
});
