import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {robotGlyph} from '#/deferredGlyphs.tsx';
import {DisclosureRow} from '#/DisclosureRow.tsx';

/*
 * Constants.
 */

const TEXT_COLUMN_WIDTHS = [320, 390, 1280];
const PAGE_GUTTER_PX = 16;

/*
 * Tests.
 */

test.each(TEXT_COLUMN_WIDTHS)('a text row bleeds without moving prose or scrolling at %i px', async width => {
  const originalViewport = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(originalViewport.width, originalViewport.height));
  await page.viewport(width, originalViewport.height);
  const screen = await render(
    <main style={{width: width - PAGE_GUTTER_PX * 2, marginInline: PAGE_GUTTER_PX}}>
      <p>Choose your agent for setup.</p>
      <DisclosureRow label="Claude Code" glyph={robotGlyph} isExpanded={false} controls={undefined} />
      <p>Write notebooks from your terminal.</p>
    </main>
  );
  const button = screen.getByRole('button', {name: 'Claude Code'}).element();
  const prose = screen.getByText('Choose your agent for setup.').element().getBoundingClientRect();
  const row = button.getBoundingClientRect();
  const icons = button.querySelectorAll('svg');
  const first = icons[0]!.getBoundingClientRect();
  const last = icons[1]!.getBoundingClientRect();
  expect(first.left).toBeCloseTo(prose.left);
  expect(last.right).toBeCloseTo(prose.right);
  expect(row.left).toBeLessThan(prose.left);
  expect(row.right).toBeGreaterThan(prose.right);
  expect(first.left - row.left).toBeCloseTo(row.right - last.right);
  const rest = getComputedStyle(button).backgroundImage;
  await userEvent.hover(button);
  await expect.poll(() => getComputedStyle(button).backgroundImage).not.toBe(rest);
  await userEvent.unhover(button);
  await userEvent.keyboard('{Tab}');
  await expect.element(button).toHaveFocus();
  const focus = getComputedStyle(button);
  const ringReach = Number.parseFloat(focus.outlineWidth) + Number.parseFloat(focus.outlineOffset);
  expect(focus.outlineStyle).toBe('solid');
  expect(row.left - ringReach).toBeGreaterThan(0);
  expect(row.right + ringReach).toBeLessThan(width);
  expect(document.documentElement.scrollWidth).toBe(width);
  expect(button.getBoundingClientRect().toJSON()).toEqual(row.toJSON());
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('a disclosure keeps its name and control target while keyboard activation changes its state', async () => {
  function Example() {
    const [isExpanded, setIsExpanded] = useState(false);
    return (
      <>
        <DisclosureRow
          label="Setup"
          isExpanded={isExpanded}
          controls="setup"
          onPress={() => setIsExpanded(!isExpanded)}
        />
        <div id="setup" hidden={!isExpanded}>
          Setup steps
        </div>
      </>
    );
  }
  const screen = await render(<Example />);
  const row = screen.getByRole('button', {name: 'Setup', exact: true});
  await userEvent.keyboard('{Tab}{Enter}');
  await expect.element(row).toHaveAttribute('aria-expanded', 'true');
  await expect.element(screen.getByText('Setup steps')).toBeVisible();
  await expect.element(row).toHaveAttribute('aria-controls', 'setup');
  await userEvent.keyboard(' ');
  await expect.element(row).toHaveAttribute('aria-expanded', 'false');
  await expect.element(screen.getByText('Setup steps')).not.toBeVisible();
  await screen.rerender(<DisclosureRow label="Setup" isExpanded={false} controls="setup" isDisabled />);
  await expect.element(row).toBeDisabled();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
