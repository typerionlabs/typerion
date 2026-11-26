import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {downloadGlyph, IconButton, settingsGlyph} from '@typerionlabs/ui';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {CellMenu} from '#/CellMenu.tsx';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {observeDeferredSpeech, recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {NotebookMenu} from '#/NotebookMenu.tsx';

/*
 * Constants.
 */

/** Twice the tooltip delay, so an unwanted tooltip has time to appear. */
const TOOLTIP_WAIT_MS = 400;

/*
 * Tests.
 */

test.each(['cell', 'title', 'row'] as const)(
  'the %s menu leads its actions with icons and keeps its trigger name without a redundant tooltip',
  async surface => {
    const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const download = {id: 'download', label: 'Download', glyph: downloadGlyph, onAction: vi.fn()};
    const actions = {
      onRename: vi.fn(),
      onAddBelow: vi.fn(),
      onMoveUp: undefined,
      onMoveDown: undefined,
      onDelete: vi.fn(),
      readParts: ['output'] as const,
      onReadPartsChange: vi.fn(),
      isPreview: false,
      onTogglePreview: vi.fn()
    };
    const nameBySurface = {cell: 'Actions for cell config', title: 'Circle', row: 'More for Circle'};
    const menus = {
      cell: <CellMenu cellName="config" actions={actions} notebookExports={undefined} />,
      title: (
        <DraftTitleMenu
          id={SAMPLE_ID}
          title="Circle"
          store={host.store}
          download={download}
          access={undefined}
        />
      ),
      row: (
        <NotebookMenu
          notebook={{id: SAMPLE_ID, title: 'Circle'}}
          store={host.store}
          ownerKey={undefined}
          onRemove={vi.fn()}
          download={download}
        />
      )
    };
    await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <IconButton glyph={settingsGlyph} label="Settings" />
        {menus[surface]}
      </AppProvider>
    );
    await userEvent.keyboard('{Tab}');
    await expect.element(page.getByRole('tooltip', {includeHidden: true})).toBeInTheDocument();
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const trigger = page.getByRole('button', {name: nameBySurface[surface], exact: true});
    trigger.element().focus();
    await userEvent.hover(trigger);
    vi.advanceTimersByTime(TOOLTIP_WAIT_MS);
    await expect.element(trigger).toHaveAccessibleName(nameBySurface[surface]);
    await expect.poll(() => page.getByRole('tooltip', {includeHidden: true}).query()).toBeNull();
    vi.useRealTimers();
    await userEvent.click(trigger);
    const labels =
      surface === 'cell'
        ? ['Rename', 'Add cell below…', 'Move up', 'Move down', 'Code', 'Output', 'Use as preview', 'Delete']
        : ['Download .typerion.md', 'Delete…'];
    for (const label of labels) {
      const isChoice = label === 'Code' || label === 'Output' || label === 'Use as preview';
      const role = isChoice ? 'menuitemcheckbox' : 'menuitem';
      const item = page.getByRole(role, {name: label, exact: true});
      await expect.element(item).toBeVisible();
      expect(item.element().firstElementChild?.tagName.toLowerCase()).toBe('svg');
      expect(item.element().firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    }
    await userEvent.keyboard('{Escape}');
  }
);

test.each([
  ['pointer confirm', 'deleted', 'closed'],
  ['keyboard confirm', 'deleted', 'closed'],
  ['Escape', 'canceled', 'closed'],
  ['outside click', 'canceled', 'closed'],
  ['hover away', 'canceled', 'open'],
  ['focus away', 'canceled', 'open'],
  ['other action', 'canceled', 'closed'],
  ['timeout', 'expired', 'open'],
  ['unarmed Escape', 'unarmed', 'closed'],
  ['unarmed outside click', 'unarmed', 'closed'],
  ['unmount', 'unmounted', 'closed']
] as const)('delete feedback reflects %s', async (path, result, menu) => {
  const onDelete = vi.fn();
  const onRename = vi.fn();
  const screen = await render(
    <>
      <IconButton glyph={settingsGlyph} label="Outside" />
      <CellMenu
        cellName="config"
        notebookExports={undefined}
        actions={{
          onRename,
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
    </>
  );
  const speech = recordLiveSpeech();
  onTestFinished(() => {
    speech.stop();
    vi.useRealTimers();
  });
  await screen.getByRole('button', {name: 'Actions for cell config'}).click();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  const isArmed = result !== 'unarmed';
  if (isArmed) {
    await screen.getByRole('menuitem', {name: 'Delete', exact: true}).click();
    await observeDeferredSpeech();
    expect(speech.read()).toEqual(['Press again to delete.']);
  }
  const gestures = {
    'pointer confirm': () => screen.getByRole('menuitem', {name: 'Confirm delete', exact: true}).click(),
    'keyboard confirm': () => userEvent.keyboard('{Enter}'),
    Escape: () => userEvent.keyboard('{Escape}'),
    'outside click': () =>
      userEvent.click(screen.getByRole('button', {name: 'Outside', includeHidden: true}), {force: true}),
    'hover away': () => userEvent.hover(screen.getByRole('menuitem', {name: 'Rename', exact: true})),
    'focus away': () => userEvent.keyboard('{ArrowUp}'),
    'other action': () => screen.getByRole('menuitem', {name: 'Rename', exact: true}).click(),
    timeout: () => vi.advanceTimersByTimeAsync(4_000),
    'unarmed Escape': () => userEvent.keyboard('{Escape}'),
    'unarmed outside click': () =>
      userEvent.click(screen.getByRole('button', {name: 'Outside', includeHidden: true}), {force: true}),
    unmount: () => screen.unmount()
  };
  await gestures[path]();
  await observeDeferredSpeech();
  const isCompleted = result === 'deleted';
  const isCanceled = result === 'canceled';
  expect(speech.read()).toEqual([
    ...(isArmed ? ['Press again to delete.'] : []),
    ...(isCanceled ? ['Delete canceled.'] : [])
  ]);
  expect(onDelete).toHaveBeenCalledTimes(isCompleted ? 1 : 0);
  expect(onRename).toHaveBeenCalledTimes(path === 'other action' ? 1 : 0);
  if (menu === 'open') {
    await expect.element(screen.getByRole('menuitem', {name: 'Delete', exact: true})).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await observeDeferredSpeech();
    expect(speech.read().filter(words => words === 'Delete canceled.')).toHaveLength(isCanceled ? 1 : 0);
  }
});

test('delete confirmation holds its geometry and cancels when the pointer or keyboard moves away', async () => {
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
  await screen.getByRole('button', {name: 'Actions for cell config'}).click();
  const menu = screen.getByRole('menu');
  await expect.element(menu).toBeVisible();
  await document.fonts.ready;
  const originalMenu = menu.element().getBoundingClientRect().toJSON();
  const item = screen.getByRole('menuitem', {name: 'Delete', exact: true});
  const originalItem = item.element().getBoundingClientRect().toJSON();
  const rename = screen.getByRole('menuitem', {name: 'Rename', exact: true});
  await item.click();
  const confirmation = screen.getByRole('menuitem', {name: 'Confirm delete', exact: true});
  await expect.element(confirmation).toBeVisible();
  expect(menu.element().getBoundingClientRect().toJSON()).toEqual(originalMenu);
  expect(confirmation.element().getBoundingClientRect().toJSON()).toEqual(originalItem);
  expect(getComputedStyle(confirmation.element()).color).not.toBe(getComputedStyle(rename.element()).color);
  await userEvent.hover(rename);
  await expect.element(screen.getByRole('menuitem', {name: 'Delete', exact: true})).toBeVisible();
  await userEvent.keyboard('{End}{Enter}');
  await expect.element(confirmation).toBeVisible();
  await userEvent.keyboard('{ArrowUp}');
  await expect.element(screen.getByRole('menuitem', {name: 'Delete', exact: true})).toBeVisible();
  expect(onDelete).not.toHaveBeenCalled();
  await userEvent.keyboard('{End}{Enter}');
  await expect.element(confirmation).toBeVisible();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => onDelete.mock.calls.length).toBe(1);
});
