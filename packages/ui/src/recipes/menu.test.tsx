import '#/index.css';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {settingsGlyph} from '#/deferredGlyphs.tsx';
import {externalLinkGlyph} from '#/glyphs.tsx';
import {emulateReaderMode, READER_MODES} from '#/media.fixture.ts';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';

/*
 * Tests.
 */

test.each(READER_MODES)('trailing ink follows the row on hover and focus in %s', async mode => {
  await emulateReaderMode(mode);
  onTestFinished(() => emulateReaderMode('light'));
  const screen = await render(
    <MenuTrigger>
      <Button>Actions</Button>
      <Menu>
        <MenuItem>Copy link</MenuItem>
        <MenuItem icon={settingsGlyph} iconEnd={externalLinkGlyph}>
          Settings elsewhere
        </MenuItem>
        <MenuItem tone="danger" iconEnd={externalLinkGlyph}>
          Delete elsewhere
        </MenuItem>
      </Menu>
    </MenuTrigger>
  );
  await screen.getByRole('button', {name: 'Actions'}).click();
  const item = screen.getByRole('menuitem', {name: 'Settings elsewhere'});
  const row = item.element();
  const leading = row.querySelector('svg')!;
  const trailing = row.lastElementChild!;
  const danger = screen.getByRole('menuitem', {name: 'Delete elsewhere'});
  expect(getComputedStyle(leading).color).toBe(getComputedStyle(row).color);
  if (mode === 'light' || mode === 'dark') {
    expect(getComputedStyle(trailing).color).not.toBe(getComputedStyle(row).color);
  } else {
    expect(getComputedStyle(trailing).color).toBe(getComputedStyle(row).color);
    expect(getComputedStyle(danger.element().lastElementChild!).color).toBe(
      getComputedStyle(danger.element()).color
    );
  }
  await userEvent.hover(item);
  expect(getComputedStyle(trailing).color).toBe(getComputedStyle(row).color);
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(danger).toHaveFocus();
  expect(getComputedStyle(danger.element().lastElementChild!).color).toBe(
    getComputedStyle(danger.element()).color
  );
  await userEvent.keyboard('{ArrowUp}');
  await expect.element(item).toHaveFocus();
  expect(getComputedStyle(trailing).color).toBe(getComputedStyle(row).color);
});
