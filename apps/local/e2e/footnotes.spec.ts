import {expect, test} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';

/*
 * Tests.
 */

for (const [notebook, cell] of [
  ['sailing', 'the-squeeze'],
  ['text-cells', 'sources']
] as const) {
  test(`${notebook} opens note fragments below the bar and returns visibly to their references`, async ({
    page
  }) => {
    const referenceId = `${cell}-note-ref-1-1`;
    await gotoHydrated(page, `/examples/${notebook}#${referenceId}`);
    const reference = page.locator(`[id="${referenceId}"]`);
    const bar = page.locator('main > header');
    const barBottom = await bar.evaluate(element => element.getBoundingClientRect().bottom);
    await expect.poll(async () => (await reference.boundingBox())!.y).toBeGreaterThanOrEqual(barBottom);
    const backlink = page.getByRole('link', {name: 'Back to note 1, reference 1', exact: true});
    await expect(backlink).toHaveAttribute('href', `#${referenceId}`);
    await backlink.click();
    await expect(reference).toBeFocused();
    const expectedTop = await reference.evaluate(element => {
      const top = element.getBoundingClientRect().top + scrollY;
      const clearance = Number.parseFloat(getComputedStyle(element).scrollMarginTop);
      const maxScroll = document.documentElement.scrollHeight - innerHeight;
      return top - Math.min(top - clearance, maxScroll);
    });
    await expect.poll(async () => (await reference.boundingBox())!.y).toBeCloseTo(expectedTop, 0);
    expect(await backlink.evaluate(element => element.parentElement?.tagName)).toBe('P');
    if (notebook === 'sailing') {
      const sources = page.getByRole('region', {name: 'Sources', exact: true});
      await expect(sources.getByRole('link')).toHaveAttribute(
        'href',
        'https://usvmyg.org/archives/the-model-engineer-and-amateur-electrician-1927/'
      );
      await page.getByRole('link', {name: 'Source 1', exact: true}).click();
      await expect(page.locator('#source-1')).toBeFocused();
      await sources.getByRole('button', {name: 'Back to where the text cites source 1', exact: true}).click();
      await expect(page.getByRole('link', {name: 'Source 1', exact: true})).toBeFocused();
    }
  });
}
