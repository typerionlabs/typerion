import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';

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

  await expect.element(screen.getByRole('tooltip')).toHaveTextContent(`Close${CLOSE_SHORTCUT_TEXT}`);
  await expect.element(button).toHaveAttribute('aria-keyshortcuts', 'Meta+W Control+W');
  await expect.element(button).not.toHaveAttribute('aria-describedby');
});
