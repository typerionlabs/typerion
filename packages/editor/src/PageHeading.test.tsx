import '#/index.css';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {NotebookHero} from '#/NotebookHero.tsx';
import {PageHeading} from '#/PageHeading.tsx';

/*
 * Constants.
 */

const TITLE = 'The colors of stars';

const SUMMARY =
  'Light from heat, and why a star’s color is its temperature, from Orion’s shoulder to its foot.';

/** A desktop window, and the narrowest phone, where the title takes its smaller size. */
const WIDTHS = [1280, 320] as const;

const HEIGHT = 800;

/*
 * Tests.
 */

test.each(WIDTHS)(
  'at %i px, the title and description sit in the same boxes in Edit as in Preview',
  async width => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    onTestFinished(() => page.viewport(previous.width, previous.height));
    await page.viewport(width, HEIGHT);

    const edit = await render(
      <NotebookHero title={TITLE} summary={SUMMARY} onTitleChange={() => {}} onSummaryChange={() => {}} />
    );
    const editBoxes = {
      title: readBox(edit.getByRole('textbox', {name: 'Title'}).element()),
      description: readBox(edit.getByRole('textbox', {name: 'Description'}).element())
    };
    await edit.unmount();

    const preview = await render(<PageHeading title={TITLE} lede={SUMMARY} lines="fields" />);
    const previewBoxes = {
      title: readBox(preview.getByText(TITLE).element()),
      description: readBox(preview.getByText(SUMMARY).element())
    };

    expect(previewBoxes).toEqual(editBoxes);
  }
);

/*
 * Helpers.
 */

/**
 * Where a line's text starts and how much room it takes, to the whole pixel a reader sees. A field fits
 * its height to whole pixels, so a fraction below one is no move.
 */
function readBox(element: Element) {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    fontSize: style.fontSize,
    paddingLeft: style.paddingLeft,
    paddingTop: style.paddingTop
  };
}
