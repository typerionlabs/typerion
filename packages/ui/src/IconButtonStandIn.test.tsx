import {act, useLayoutEffect, useState} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {moreHorizontalGlyph} from '#/deferredGlyphs.tsx';
import {EARLY_PRESS_OWNER_ATTRIBUTE, forwardEarlyPress} from '#/EarlyButton.tsx';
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

test('a separately painted control transfers its press once to a differently identified live menu', async () => {
  function SeparatePaint() {
    const [isReady, setIsReady] = useState(false);
    return (
      <>
        {!isReady && (
          <IconButtonStandIn
            id="server-account"
            earlyAction="account"
            glyph={moreHorizontalGlyph}
            label="Painted account"
          />
        )}
        {isReady && (
          <MenuTrigger>
            <Button id="live-account" data-early-action="account">
              Current account
            </Button>
            <Menu aria-label="Account">
              <MenuItem id="settings">Settings</MenuItem>
            </Menu>
          </MenuTrigger>
        )}
        <Button onPress={() => setIsReady(true)}>Load live menu</Button>
      </>
    );
  }
  const server = renderOnServer(<SeparatePaint />);
  const source = page.getByRole('button', {name: 'Painted account'}).element() as HTMLButtonElement;
  await userEvent.click(page.getByRole('button', {name: 'Painted account'}));
  await server.hydrate();
  await userEvent.click(page.getByRole('button', {name: 'Load live menu'}));
  const target = page.getByRole('button', {name: 'Current account'}).element() as HTMLButtonElement;
  await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  forwardEarlyPress(source, target);
  await expect.element(page.getByRole('menu')).toBeVisible();
  forwardEarlyPress(source, target);
  await expect.element(page.getByRole('menu')).toBeVisible();
});

test('keyboard focus on a stand-in moves to the menu trigger that replaces it, so Enter opens the menu', async () => {
  const arrival = {arrive: (): void => undefined};
  function ArrivingMenu() {
    const [hasArrived, setHasArrived] = useState(false);
    useLayoutEffect(() => {
      arrival.arrive = () => setHasArrived(true);
    }, []);
    if (!hasArrived) {
      return (
        <IconButtonStandIn
          id="arriving-notebook"
          earlyAction="notebook"
          glyph={moreHorizontalGlyph}
          label="Notebook"
        />
      );
    }
    return (
      <MenuTrigger>
        <Button id="arriving-notebook" data-early-action="notebook">
          Notebook
        </Button>
        <Menu aria-label="Notebook">
          <MenuItem id="delete">Delete…</MenuItem>
        </Menu>
      </MenuTrigger>
    );
  }
  const server = renderOnServer(<ArrivingMenu />);
  await server.hydrate();
  await userEvent.keyboard('{Tab}');
  const standIn = page.getByRole('button', {name: 'Notebook'}).element();
  expect(document.activeElement).toBe(standIn);
  act(() => arrival.arrive());
  const trigger = page.getByRole('button', {name: 'Notebook'});
  await expect.element(trigger).toHaveFocus();
  expect(trigger.element()).not.toBe(standIn);
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('menuitem', {name: 'Delete…'})).toBeVisible();
});
