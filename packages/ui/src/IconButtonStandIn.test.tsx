import {useState} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {moreHorizontalGlyph} from '#/deferredGlyphs.tsx';
import {EARLY_PRESS_OWNER_ATTRIBUTE} from '#/EarlyButton.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {IconButtonStandIn} from '#/IconButtonStandIn.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';

/*
 * Tests.
 */

test.each(['before hydration', 'after hydration'] as const)(
  'a stand-in pressed %s leaves adoption to the real menu that replaces it',
  async timing => {
    const root = document.documentElement;
    const previous = root.getAttribute(EARLY_PRESS_OWNER_ATTRIBUTE);
    root.setAttribute(EARLY_PRESS_OWNER_ATTRIBUTE, 'retiring-owner');
    onTestFinished(() => {
      if (previous === null) {
        root.removeAttribute(EARLY_PRESS_OWNER_ATTRIBUTE);
      } else {
        root.setAttribute(EARLY_PRESS_OWNER_ATTRIBUTE, previous);
      }
    });
    function WaitingMenu() {
      const [isReady, setIsReady] = useState(false);
      return (
        <>
          <div id="retiring-owner">
            {isReady ? (
              <Button id="waiting-account" data-early-action="account">
                Account
              </Button>
            ) : (
              <IconButtonStandIn
                id="waiting-account"
                earlyAction="account"
                glyph={moreHorizontalGlyph}
                label="Account"
              />
            )}
          </div>
          {isReady && (
            <MenuTrigger>
              <Button data-early-action="account">Current account</Button>
              <Menu aria-label="Account">
                <MenuItem id="settings">Settings</MenuItem>
              </Menu>
            </MenuTrigger>
          )}
          <Button onPress={() => setIsReady(true)}>Load menu</Button>
        </>
      );
    }
    const server = renderOnServer(<WaitingMenu />);
    if (timing === 'after hydration') {
      await server.hydrate();
    }
    await userEvent.click(page.getByRole('button', {name: 'Account', exact: true}));
    await userEvent.click(page.getByRole('button', {name: 'Account', exact: true}));
    if (timing === 'before hydration') {
      await server.hydrate();
    }
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    await userEvent.click(page.getByRole('button', {name: 'Load menu'}));
    await expect.element(page.getByRole('menu')).toBeVisible();
  }
);
