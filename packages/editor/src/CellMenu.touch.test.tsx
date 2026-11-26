import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {CellMenu} from '#/CellMenu.tsx';

/*
 * Constants.
 */

const PHONE_WIDTH_PX = 320;
const PHONE_HEIGHT_PX = 844;

/*
 * Tests.
 */

test('a touch delete confirmation keeps the menu and destructive item in place', async () => {
  const {innerWidth, innerHeight} = window;
  await page.viewport(PHONE_WIDTH_PX, PHONE_HEIGHT_PX);
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  const onDelete = vi.fn();
  const screen = await render(
    <CellMenu
      cellName="config"
      notebookExports={undefined}
      actions={{
        onRename: vi.fn(),
        onAddBelow: vi.fn(),
        onMoveUp: undefined,
        onMoveDown: undefined,
        onDelete,
        readParts: ['output'],
        onReadPartsChange: vi.fn(),
        isPreview: false,
        onTogglePreview: vi.fn()
      }}
    />
  );
  const trigger = screen.getByRole('button', {name: 'Actions for cell config'});
  await trigger.click();
  const menu = screen.getByRole('menu');
  await expect.element(menu).toBeVisible();
  await document.fonts.ready;
  const originalMenu = menu.element().getBoundingClientRect().toJSON();
  const item = screen.getByRole('menuitem', {name: 'Delete', exact: true});
  const originalItem = item.element().getBoundingClientRect().toJSON();
  await item.click();
  const confirmation = screen.getByRole('menuitem', {name: 'Confirm delete', exact: true});
  await expect.element(confirmation).toBeVisible();
  expect(menu.element().getBoundingClientRect().toJSON()).toEqual(originalMenu);
  expect(confirmation.element().getBoundingClientRect().toJSON()).toEqual(originalItem);
  expect(onDelete).not.toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await expect.element(screen.getByRole('menuitem', {name: 'Delete', exact: true})).toBeVisible();
});
