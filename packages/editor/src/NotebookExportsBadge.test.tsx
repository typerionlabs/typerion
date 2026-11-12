import '#/index.css';
import {emulateTouchScreen, readTouchReach} from '@typerionlabs/ui/testing/pointer';
import axe from 'axe-core';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {NotebookExportsBadge} from '#/NotebookExportsBadge.tsx';

/*
 * Constants.
 */

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/** A small button's one-line height, `control.sm`. */
const BADGE_HEIGHT_PX = 28;

/** Narrower than the badge's full name. */
const NARROW_WIDTH = 60;

const IMPORT_TEXT = "import {stars, type Star} from 'typerion:examples/stars';";

/*
 * Tests.
 */

test('a press opens the names with the expanded state told, and closing returns focus to the badge', async () => {
  const screen = await render(<NotebookExportsBadge names={['stars', 'Star']} importText={undefined} />);
  const badge = screen.getByRole('button', {name: 'Notebook exports'});
  await expect.element(badge).toHaveAttribute('aria-expanded', 'false');

  await userEvent.click(badge);

  const card = screen.getByRole('dialog', {name: 'Notebook exports'});
  await expect.element(card.getByText('This notebook exports these names.')).toBeVisible();
  await expect.element(screen.getByRole('list', {name: 'Exported names'})).toHaveTextContent('starsStar');
  await expect.element(badge).toHaveAttribute('aria-expanded', 'true');
  expect((await axe.run(card.element())).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');
  await expect.element(card).not.toBeInTheDocument();
  await expect.element(badge).toHaveFocus();
});

test('a notebook that exports nothing still opens its card, which says so', async () => {
  const screen = await render(<NotebookExportsBadge names={[]} importText={undefined} />);

  await userEvent.click(screen.getByRole('button', {name: 'No exports'}));

  await expect
    .element(screen.getByRole('dialog', {name: 'Notebook exports'}))
    .toHaveTextContent(
      'A notebook exports what the code cell it ends with exports. This one exports nothing.'
    );
});

test('hovering the badge styles it as pressable and shows no tooltip', async () => {
  const screen = await render(<NotebookExportsBadge names={['stars']} importText={undefined} />);
  const badge = screen.getByRole('button', {name: 'Notebook exports'});

  await userEvent.hover(badge);

  await expect.element(badge).toHaveAttribute('data-hovered', 'true');
  await expect.element(screen.getByRole('tooltip')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

test('an addressed notebook offers its import line, and Copy tells once that it copied, staying open', async () => {
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const screen = await render(<NotebookExportsBadge names={['stars', 'Star']} importText={IMPORT_TEXT} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebook exports'}));
  const card = screen.getByRole('dialog', {name: 'Notebook exports'});
  await expect.element(card.getByText('A notebook that imports this one gets these names.')).toBeVisible();

  await userEvent.click(screen.getByRole('button', {name: 'Copy'}));

  expect(writeText).toHaveBeenCalledExactlyOnceWith(IMPORT_TEXT);
  await expect.element(screen.getByRole('button', {name: 'Copied'})).toBeVisible();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Copied');
  await expect.element(card).toBeVisible();
});

test('an addressed notebook that exports nothing says an importer gets nothing', async () => {
  const screen = await render(<NotebookExportsBadge names={[]} importText={IMPORT_TEXT} />);

  await userEvent.click(screen.getByRole('button', {name: 'No exports'}));

  await expect
    .element(screen.getByRole('dialog'))
    .toHaveTextContent(
      'A notebook shares what the code cell it ends with exports. This one exports nothing, so a notebook that imports it gets nothing.'
    );
});

test('from the keyboard the badge shows its focus ring, and on a touch screen it reaches a finger', async () => {
  await emulateTouchScreen();
  const screen = await render(<NotebookExportsBadge names={['stars']} importText={undefined} />);
  const badge = screen.getByRole('button', {name: 'Notebook exports'});

  await userEvent.keyboard('{Tab}');

  await expect.element(badge).toHaveFocus();
  await expect.element(badge).toHaveAttribute('data-focus-visible');
  expect(readTouchReach(badge.element()).height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
});

test('a badge squeezed narrower than its name stays one line and ends in an ellipsis', async () => {
  const screen = await render(
    <div style={{display: 'flex', width: `${NARROW_WIDTH}px`}}>
      <NotebookExportsBadge names={[]} importText={undefined} />
    </div>
  );
  const badge = screen.getByRole('button', {name: 'No exports'}).element();
  const text = badge.querySelector('span');
  expect(badge.getBoundingClientRect().width).toBeLessThanOrEqual(NARROW_WIDTH);
  expect(badge.getBoundingClientRect().height).toBe(BADGE_HEIGHT_PX);
  expect(text === null ? undefined : getComputedStyle(text).textOverflow).toBe('ellipsis');
  expect(text === null ? 0 : text.scrollWidth).toBeGreaterThan(text?.clientWidth ?? 0);
});
