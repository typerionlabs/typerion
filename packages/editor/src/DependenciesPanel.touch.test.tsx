import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {readTouchReach, tapFinger} from '@typerionlabs/ui/testing/pointer';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DependenciesPanel} from '#/DependenciesPanel.tsx';
import type {Dependencies} from '#/dependencyRows.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import type {EditorHost} from '#/types/host.ts';
import {resizeViewport} from '#/viewport.fixture.ts';

const ID = 'dependency-touch';
const TEXT =
  '---\ntyperion: 1\ntitle: Package pins\n---\n\n```ts {#answer}\nexport const answer = 42;\n```\n';
const TOUCH_TARGET_PX = 44;
const VERSION_FACE_PX = 28;
const dependencies: Dependencies = {
  label: 'Dependencies',
  rows: [
    {
      source: 'npm',
      name: 'three',
      version: '0.186.1',
      cellNames: ['answer'],
      failure: undefined,
      from: undefined,
      origin: 'authored',
      isUnused: false,
      neededBy: undefined
    },
    ...Array.from({length: 61}, (_, index) => ({
      source: 'cran' as const,
      name: `package-${index}`,
      version: '1.0.0',
      cellNames: [],
      failure: undefined,
      from: undefined,
      origin: 'resolved' as const,
      isUnused: false,
      neededBy: ['plotly']
    }))
  ],
  nodes: [
    {
      specifier: 'typerion:constants/math',
      kind: 'constants',
      title: undefined,
      failure: undefined,
      cellNames: ['answer']
    }
  ]
};

test.each([1700, 390].flatMap(width => ['light', 'dark'].map(theme => ({width, theme}))))(
  'dependency controls keep their touch reach at $width px in $theme',
  async ({width, theme}) => {
    await resizeViewport(width);
    window.location.hash = '';
    document.documentElement.className = theme;
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1', notebooks: {[ID]: TEXT}});
    const host: EditorHost = {
      ...base,
      slots: {
        draftAction: (_api, open) => ({id: 'tools', label: 'Tools', onAction: open}),
        draftPanel: props => (
          <DependenciesPanel
            {...props}
            dependencies={dependencies}
            store={base.store}
            readNodePath={() => '/constants/math'}
          />
        )
      }
    };
    host.navigate(host.paths.edit(ID));
    const queryClient = new QueryClient();
    const screen = await render(
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={ID}>
          <DraftPage id={ID} />
        </AppShell>
      </AppProvider>
    );
    onTestFinished(async () => {
      await screen.unmount();
      queryClient.clear();
      window.location.hash = '';
      document.documentElement.className = '';
    });
    await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
    const tools = screen.getByRole('button', {name: 'Tools', exact: true});
    if (tools.query() === null) {
      await screen.getByRole('button', {name: 'More actions', exact: true}).click();
      await page.getByRole('menuitem', {name: 'Tools', exact: true}).click();
    } else {
      await tools.click();
    }
    const packages = page.getByRole('list', {name: 'TypeScript packages'});
    await vi.waitFor(() =>
      expect(packages.element().getBoundingClientRect().right).toBeLessThanOrEqual(width)
    );
    const version = page.getByRole('button', {name: 'three, pinned to 0.186.1. Change version'}).element();
    const open = page.getByRole('link', {name: 'Open constants/math (opens in a new tab)'}).element();
    const notebooks = page.getByRole('list', {name: 'Notebooks and constants'});
    const cell = notebooks.getByRole('link', {name: 'answer', exact: true}).element();
    const versionBox = version.getBoundingClientRect();
    const openBox = open.getBoundingClientRect();
    const versionReach = readTouchReach(version);
    const openReach = readTouchReach(open);
    const cellBox = cell.getBoundingClientRect();
    const packageCell = packages.getByRole('link', {name: 'answer'}).element().getBoundingClientRect();
    expect(versionBox.height).toBe(VERSION_FACE_PX);
    for (const target of [versionReach, openReach, cellBox, packageCell]) {
      expect(target.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
      expect(target.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    }
    expect(packageCell.top).toBeGreaterThanOrEqual(
      versionBox.top + versionBox.height / 2 + versionReach.height / 2
    );
    expect(cellBox.top).toBeGreaterThanOrEqual(openBox.top + openBox.height / 2 + openReach.height / 2);
    const disclosure = page.getByRole('button', {name: '61 sub-dependencies', exact: true}).element();
    expect(disclosure.getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    disclosure.scrollIntoView({block: 'center'});
    await tapFinger(disclosure);
    const list = page.getByRole('list', {name: 'R sub-dependencies'});
    await expect.element(list).toBeVisible();
    const panel = list.element().closest('section[aria-labelledby], [role="dialog"]')!;
    expect((await axe.run(panel)).violations).toEqual([]);
    // The link sits at the sheet's end, where centering it would scroll the page the sheet locks, which
    // no reader can do.
    cell.scrollIntoView({block: 'nearest'});
    await tapFinger(cell);
    await expect.element(notebooks).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#cell-answer');
  }
);
