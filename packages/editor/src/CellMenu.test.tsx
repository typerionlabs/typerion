import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {downloadGlyph, IconButton, settingsGlyph} from '@typerionlabs/ui';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {CellMenu} from '#/CellMenu.tsx';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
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
    const trigger = page.getByRole('button', {name: nameBySurface[surface], exact: true});
    trigger.element().focus();
    await userEvent.hover(trigger);
    const delay = createDeferred<void>();
    setTimeout(delay.resolve, TOOLTIP_WAIT_MS);
    await delay.promise;
    await expect.element(trigger).toHaveAccessibleName(nameBySurface[surface]);
    await expect.poll(() => page.getByRole('tooltip', {includeHidden: true}).query()).toBeNull();
    await userEvent.click(trigger);
    const labels =
      surface === 'cell'
        ? ['Rename', 'Add cell below…', 'Use as preview', 'Delete']
        : ['Download .typerion.md', 'Delete…'];
    for (const label of labels) {
      const role = label === 'Use as preview' ? 'menuitemcheckbox' : 'menuitem';
      const item = page.getByRole(role, {name: label, exact: true});
      await expect.element(item).toBeVisible();
      expect(item.element().firstElementChild?.tagName.toLowerCase()).toBe('svg');
      expect(item.element().firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    }
    await userEvent.keyboard('{Escape}');
  }
);
