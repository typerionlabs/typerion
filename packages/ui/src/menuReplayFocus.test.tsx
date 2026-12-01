import {act, useState} from 'react';
import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {moreHorizontalGlyph} from '#/deferredGlyphs.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {IconButtonStandIn} from '#/IconButtonStandIn.tsx';
import {createLazyPart, useNeededPart} from '#/lazyPart.ts';
import type {LazyPart} from '#/lazyPart.ts';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {pressMouse, releaseMouse} from '#/pointer.fixture.ts';

/*
 * Tests.
 */

test.each(['mouse', 'Enter', 'Space', 'assistive'] as const)(
  'a first %s press keeps its modality when the entire menu trigger loads after its stand-in',
  async input => {
    const gate: {resolve: () => void} = {resolve: () => undefined};
    const ready = new Promise<void>(resolve => {
      gate.resolve = resolve;
    });
    const part = createLazyPart(async () => {
      await ready;
      return ArrivedMenu;
    });
    const server = renderOnServer(<WaitingMenu part={part} />);
    await server.hydrate();
    if (input === 'mouse') {
      await page.getByRole('button', {name: 'Notebook'}).click();
    } else if (input === 'assistive') {
      const button = page.getByRole('button', {name: 'Notebook'}).element();
      if (!(button instanceof HTMLButtonElement)) {
        throw new Error('The notebook trigger must be a button.');
      }
      button.click();
    } else {
      const key = input === 'Enter' ? '{Enter}' : ' ';
      await userEvent.keyboard(`{Tab}${key}`);
    }
    await act(async () => {
      gate.resolve();
      await part.load();
    });
    await expect.element(page.getByRole('menu')).toBeVisible();
    const item = page.getByRole('menuitem', {name: 'View published'}).element();
    const isFocusVisible = input !== 'mouse';
    expect(item.hasAttribute('data-focus-visible')).toBe(isFocusVisible);
    expect(getComputedStyle(item).outlineStyle).toBe(isFocusVisible ? 'solid' : 'none');
    if (input === 'Enter' || input === 'Space') {
      await userEvent.keyboard('{Escape}');
      const button = page.getByRole('button', {name: 'Notebook'});
      await expect.element(button).toHaveFocus();
      expect(getComputedStyle(button.element()).outlineStyle).toBe('solid');
      return;
    }
    const outside = {x: innerWidth - 10, y: innerHeight - 10};
    await pressMouse(outside);
    try {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      expect(item.hasAttribute('data-focus-visible')).toBe(false);
      expect(getComputedStyle(item).outlineStyle).toBe('none');
    } finally {
      await releaseMouse(outside);
    }
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  }
);

/*
 * Helpers.
 */

function WaitingMenu({part}: {part: LazyPart<typeof ArrivedMenu>}) {
  const {loaded: Content} = useNeededPart(part, true);
  return Content === undefined ? (
    <IconButtonStandIn
      id="cold-notebook"
      earlyAction="cold-menu"
      glyph={moreHorizontalGlyph}
      label="Notebook"
    />
  ) : (
    <Content />
  );
}

function ArrivedMenu() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <MenuTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
      <Button id="cold-notebook" data-early-action="cold-menu">
        Notebook
      </Button>
      <Menu>
        <MenuItem>View published</MenuItem>
      </Menu>
    </MenuTrigger>
  );
}
