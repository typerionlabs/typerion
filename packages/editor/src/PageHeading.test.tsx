import '#/index.css';
import {Wordmark} from '@typerionlabs/ui';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {NotebookHero} from '#/NotebookHero.tsx';
import {PageHeading} from '#/PageHeading.tsx';

/*
 * Constants.
 */

const TITLE = 'Phyllotaxis, or why sunflower seeds spiral by the golden angle, seed after seed';

const SUMMARY =
  'Light from heat, and why a star’s color is its temperature, from Orion’s shoulder to its foot.';

/** A desktop window, and the narrowest phone, where the title takes its smaller size. */
const WIDTHS = [1280, 320] as const;

const HEIGHT = 800;

/*
 * Tests.
 */

for (const summary of [SUMMARY, '']) {
  test.each(WIDTHS)(
    `at %i px, Edit and Preview keep the title and ${summary === '' ? 'empty' : 'filled'} description in place`,
    async width => {
      const previous = {width: window.innerWidth, height: window.innerHeight};
      onTestFinished(() => page.viewport(previous.width, previous.height));
      await page.viewport(width, HEIGHT);

      const edit = await render(
        <NotebookHero title={TITLE} summary={summary} onTitleChange={() => {}} onSummaryChange={() => {}} />
      );
      const editing = [
        readBox(edit.getByRole('textbox', {name: 'Title'}).element()),
        readBox(edit.getByRole('textbox', {name: 'Description'}).element())
      ];
      await edit.unmount();

      const preview = await render(
        <PageHeading title={TITLE} lede={summary} lines="fields" ledeWidth="full" />
      );
      const description = preview.container.querySelector('p > span');
      if (description === null) {
        throw new Error('Preview has no description line.');
      }
      const reading = [readBox(preview.getByText(TITLE).element()), readBox(description)];
      expect(reading).toEqual(editing);
    }
  );
}

test.each(WIDTHS)(
  'at %i px a streamed description keeps its line box before its span arrives',
  async width => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    onTestFinished(() => page.viewport(previous.width, previous.height));
    await page.viewport(width, HEIGHT);
    const screen = await render(<PageHeading title="Notes" lede="A short summary." lines="fields" />);
    await document.fonts.ready;
    const description = screen.container.querySelector('p')!;
    const populated = readBox(description);
    const contents = Array.from(description.childNodes);
    description.replaceChildren();
    const opening = readBox(description);
    description.append(...contents);
    expect(opening).toEqual(populated);
  }
);

test.each([1280, 1440, 1920, 390])(
  'at %i px a full-width description wraps only at its column edge',
  async width => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    onTestFinished(() => page.viewport(previous.width, previous.height));
    await page.viewport(width, HEIGHT);
    const lede =
      'Interactive notebooks in your browser, with cells in TypeScript, Python, R, SQL and more. Your local drafts stay in this browser’s storage.';
    const screen = await render(<PageHeading title="Typerion" lede={lede} ledeWidth="full" />);
    await document.fonts.ready;
    const description = screen.container.querySelector('p')!;
    const column = description.parentElement!;
    expect(description.getBoundingClientRect().width).toBe(column.getBoundingClientRect().width);
    const range = document.createRange();
    range.selectNodeContents(description);
    const lines = new Set([...range.getClientRects()].map(box => box.top));
    if (width === 390) {
      expect(lines.size).toBeGreaterThan(1);
    } else {
      expect(lines.size).toBe(1);
    }
    await screen.rerender(<PageHeading title="Typerion" lede={lede} />);
    if (width !== 390) {
      expect(description.getBoundingClientRect().width).toBeLessThan(column.getBoundingClientRect().width);
    }
  }
);

test.each(WIDTHS)('at %i px descriptions fill their lines before wrapping', async width => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(width, HEIGHT);
  const lede =
    'Interactive notebooks in your browser, with cells in TypeScript, Python, R, SQL and more. Your local drafts stay in this browser’s storage.';
  const screen = await render(<PageHeading title="R packages" lede={lede} />);
  await document.fonts.ready;
  const description = screen.container.querySelector('p > span')!;
  const range = document.createRange();
  range.selectNodeContents(description);
  const actual = [...range.getClientRects()].map(box => box.width);
  description.parentElement!.style.textWrap = 'wrap';
  expect(actual).toEqual([...range.getClientRects()].map(box => box.width));
});

test('a capped description keeps its width across fallback and web fonts', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(WIDTHS[0], HEIGHT);
  const screen = await render(<PageHeading title={TITLE} lede={SUMMARY} />);
  await document.fonts.ready;
  const description = screen.container.querySelector('p')!;
  screen.container.style.fontFamily = '"Typerion Sans Fallback Arial"';
  const fallbackWidth = description.getBoundingClientRect().width;
  screen.container.style.fontFamily = '"Typerion Sans"';
  expect(description.getBoundingClientRect().width).toBe(fallbackWidth);
});

test.each(WIDTHS)(
  'at %i px listing titles and descriptions stay in place with or without a mark',
  async width => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    onTestFinished(() => page.viewport(previous.width, previous.height));
    await page.viewport(width, HEIGHT);
    const screen = await render(
      <PageHeading title={<Wordmark size="title" />} lede="Published notebooks." layout="listing" />
    );
    await document.fonts.ready;
    const title = readBox(screen.getByRole('heading', {level: 1}).element());
    const description = readBox(screen.container.querySelector('p')!);
    await screen.rerender(<PageHeading title="@milo" lede="Published notebooks." layout="listing" />);
    const person = readBox(screen.getByRole('heading', {level: 1}).element());
    expect(person.y).toBe(title.y);
    expect(readBox(screen.container.querySelector('p')!)).toEqual(description);
  }
);

/*
 * Helpers.
 */

/** @sideEffect Reads element layout. */
function readBox(element: Element) {
  const {x, y, width, height} = element.getBoundingClientRect();
  return {x, y, width, height};
}
