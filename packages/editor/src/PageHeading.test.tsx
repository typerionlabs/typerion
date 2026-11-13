import '#/index.css';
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
const BOX_KEYS = ['x', 'y', 'width', 'height'] as const;
const MAX_SHIFT_PX = 0.5;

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

      const preview = await render(<PageHeading title={TITLE} lede={summary} lines="fields" />);
      const description = preview.container.querySelector('p > span');
      if (description === null) {
        throw new Error('Preview has no description line.');
      }
      const reading = [readBox(preview.getByText(TITLE).element()), readBox(description)];
      for (const [index, box] of reading.entries()) {
        for (const key of BOX_KEYS) {
          expect(
            Math.abs(box[key] - editing[index]![key]),
            `${index === 0 ? 'title' : 'description'} ${key}`
          ).toBeLessThan(MAX_SHIFT_PX);
        }
      }
    }
  );
}

/*
 * Helpers.
 */

/** @sideEffect Reads element layout. */
function readBox(element: Element) {
  const {x, y, width, height} = element.getBoundingClientRect();
  return {x, y, width, height};
}
