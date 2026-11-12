import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Tooltip} from '#/Tooltip.tsx';
import {TOOLTIP_DELAY_MS} from '#/tooltipLoad.ts';

/*
 * Constants.
 */

/** `Mod+W` as this computer writes it. */
const CLOSE_SHORTCUT_TEXT = navigator.userAgent.includes('Mac') ? '⌘W' : 'Ctrl+W';

/*
 * Tests.
 */

test("an icon button's tooltip shows its shortcut, and the button names that key without describing itself", async () => {
  const screen = await render(<IconButton glyph={closeGlyph} label="Close" shortcut="Mod+W" />);
  const button = screen.getByRole('button', {name: 'Close'});

  await userEvent.keyboard('{Tab}');

  await expect
    .element(screen.getByRole('tooltip', {includeHidden: true}))
    .toHaveTextContent(`Close${CLOSE_SHORTCUT_TEXT}`);
  await expect.element(button).toHaveAttribute('aria-keyshortcuts', 'Meta+W Control+W');
  await expect.element(button).not.toHaveAttribute('aria-describedby');
});

test('a held-back tooltip stays closed on focus, and opens once it is let through', async () => {
  const screen = await render(<HeldTooltip isDisabled />);
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'Run cell a'})).toHaveFocus();
  // Past the delay, so a tooltip that would open has opened.
  await new Promise(resolve => setTimeout(resolve, TOOLTIP_DELAY_MS * 2));
  expect(screen.getByRole('tooltip', {includeHidden: true}).query()).toBeNull();

  await screen.rerender(<HeldTooltip isDisabled={false} />);
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}{Tab}');

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toHaveTextContent('Run cell a');
});

test('a visible name tooltip keeps the named control and the whole page accessible', async () => {
  const screen = await render(
    <main>
      <IconButton glyph={closeGlyph} label="Close" />
    </main>
  );
  const button = screen.getByRole('button', {name: 'Close'});
  expect((await axe.run(document.body)).violations).toEqual([]);
  await userEvent.keyboard('{Tab}');
  await expect.element(button).toHaveFocus();
  await expect.element(screen.getByText('Close', {exact: true})).toBeVisible();
  await expect.element(screen.getByText('Close', {exact: true})).toHaveAttribute('aria-hidden', 'true');
  await expect.element(button).toBeVisible();
  expect((await axe.run(document.body)).violations).toEqual([]);
});

/*
 * Helpers.
 */

function HeldTooltip({isDisabled}: {isDisabled: boolean}) {
  return (
    <>
      <Tooltip label="Run cell a" isDisabled={isDisabled}>
        <Button aria-label="Run cell a">Run</Button>
      </Tooltip>
      <button type="button">After</button>
    </>
  );
}
