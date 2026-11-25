import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

for (const [notebook, cell] of [
  ['sailing', 'the-squeeze'],
  ['text-cells', 'sources']
] as const) {
  test(`${notebook} keeps adjacent notes arrow-free and its Sources return usable`, async ({page}) => {
    const referenceId = `${cell}-note-ref-1-1`;
    await gotoHydrated(page, `/examples/${notebook}#${referenceId}`);
    const reference = page.locator(`[id="${referenceId}"]`);
    const bar = page.locator('main > header');
    const barBottom = await bar.evaluate(element => element.getBoundingClientRect().bottom);
    await expect.poll(async () => (await reference.boundingBox())!.y).toBeGreaterThanOrEqual(barBottom);
    await reference.focus();
    await page.keyboard.press('Enter');
    const note = page.locator('#note-1');
    await expect(note).toBeFocused();
    await expect(note.locator('a.note-backlink')).toHaveCount(0);
    expect(
      await reference.evaluate(element =>
        element.closest('[data-text-prose]')?.contains(document.getElementById('note-1'))
      )
    ).toBe(true);
    const sources = page.getByRole('region', {name: 'Sources', exact: true});
    if (notebook === 'sailing') {
      await expect(sources.getByRole('link')).toHaveAttribute(
        'href',
        'https://usvmyg.org/archives/the-model-engineer-and-amateur-electrician-1927/'
      );
    }
    const citation = page.getByRole('link', {name: 'Source 1', exact: true});
    await citation.click();
    await expect(page.locator('#source-1')).toBeFocused();
    await sources.getByRole('button', {name: 'Back to where the text cites source 1', exact: true}).click();
    await expect(citation).toBeFocused();
    await expect.poll(async () => (await citation.boundingBox())!.y).toBeGreaterThanOrEqual(barBottom);
  });
}
