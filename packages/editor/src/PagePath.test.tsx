import '#/index.css';
import {IconButton, moreVerticalGlyph, sidebarShowGlyph, ThemeToggle} from '@typerionlabs/ui';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {PagePath} from '#/PagePath.tsx';

const TITLE = 'Tides';
const LONG_TITLE = 'The outer moons of Jupiter and Saturn, measured and compared by size';
const WIDTHS = [320, 390, 430, 768, 1440];
const BAR_GAP_PX = 8;
const PARENTS = [
  {name: 'an account', label: '@Milo'},
  {name: 'a guest', label: undefined},
  {name: 'a long author', label: '@Milo-Reads-Every-Notebook-Here'}
];

/*
 * Tests.
 */

test.each(PARENTS)(
  'a phone bar for $name shows a fitting title whole and ellipsizes only after its room runs out',
  async ({label}) => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    onTestFinished(() => page.viewport(previous.width, previous.height));
    for (const width of WIDTHS) {
      await page.viewport(width, 844);
      const screen = await render(<PathBar title={TITLE} label={label} />);
      const title = screen.getByText(TITLE).element();
      await expect.element(screen.getByText(TITLE)).toBeVisible();
      expect(title.clientWidth, `${width}px`).toBeGreaterThan(0);
      expect(title.scrollWidth, `${width}px`).toBe(title.clientWidth);
      await screen.rerender(<PathBar title={LONG_TITLE} label={label} />);
      const long = screen.getByText(LONG_TITLE).element();
      await expect.element(screen.getByText(LONG_TITLE)).toBeVisible();
      expect(long.getBoundingClientRect().right).toBeLessThanOrEqual(
        screen.getByRole('button', {name: 'More actions'}).element().getBoundingClientRect().left
      );
      expect(getComputedStyle(long).textOverflow).toBe('ellipsis');
      expect(long.clientWidth).toBeGreaterThan(0);
      if (width === WIDTHS[0]) {
        expect(long.scrollWidth).toBeGreaterThan(long.clientWidth);
      }
      expect(document.documentElement.scrollWidth).toBe(width);
      await screen.unmount();
    }
  }
);

/*
 * Helpers.
 */

function PathBar({title, label}: {title: string; label: string | undefined}) {
  return (
    <header
      style={{display: 'flex', gap: BAR_GAP_PX, containerName: 'pageBar', containerType: 'inline-size'}}
    >
      <IconButton glyph={sidebarShowGlyph} label="Show sidebar" />
      {label === undefined ? (
        <PagePath title={title} />
      ) : (
        <PagePath href="/@milo" label={label} title={title} />
      )}
      <IconButton glyph={moreVerticalGlyph} label="More actions" />
      <ThemeToggle />
    </header>
  );
}
