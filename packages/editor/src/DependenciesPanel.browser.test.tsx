import '#/index.css';
import {resolveModifier} from '@tanstack/react-hotkeys';
import {QueryClient} from '@tanstack/react-query';
import {computePublishedNotebookHash} from '@typerionlabs/format';
import {SidePanel} from '@typerionlabs/ui';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {DependenciesPanel} from '#/DependenciesPanel.tsx';
import type {Dependencies} from '#/dependencyRows.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import type {DraftPanelProps} from '#/types/draftActions.ts';
import type {EditorHost} from '#/types/host.ts';
import {resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const ID = 'dependencies';
const TEXT = `---
typerion: 1
title: Package pins
---

\`\`\`ts {#answer}
export const answer = 42;
\`\`\`

\`\`\`toml {.lock}
[npm]
idle = "1.2.0"
\`\`\`
`;
const CHECK_MS = 30_000;

/** A library notebook with a title, and the notebook that imports it and one the library lacks. */
const STARS_TEXT = `---
typerion: 1
title: The colors of stars
---

\`\`\`ts {#peak}
export const peak = 502;
\`\`\`
`;
const IMPORTER_ID = 'importer';
const IMPORTER_TEXT = `---
typerion: 1
title: Importer
---

\`\`\`ts {#star-colors}
import {peak} from 'typerion:examples/stars';
import 'typerion:examples/no-such-notebook';
export const color = peak;
\`\`\`
`;

/** A phone's width, where a panel is a sheet and the notebooks are a drawer. */
const NARROW_PX = 390;

const SHEET_EDGE_SLOP_PX = 1;

/** A Macintosh user agent must not override the app's keyboard platform. */
const LINUX_WEBKIT = {
  platform: 'Linux x86_64',
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'
};

/*
 * Tests.
 */

test('a host without slots gets the panel, Escape returns focus, and only Remove changes its saved pin', async () => {
  const {screen, host} = await openPanelDraft('core');
  const button = screen.getByRole('button', {name: 'Dependencies, 1 unused'});
  await expect.element(button, {timeout: CHECK_MS}).toBeVisible();
  await expect.element(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  const panel = screen.getByRole('region', {name: 'Dependencies', exact: true});
  await expect.element(panel.getByRole('heading', {name: 'Dependencies', exact: true})).toHaveFocus();
  await expect.element(button).toHaveAttribute('aria-pressed', 'true');
  await expect.element(panel.getByText('Not imported by any cell', {exact: false})).toBeVisible();
  expect((await host.store.readSaved(ID))?.text).toContain('idle = "1.2.0"');
  await userEvent.keyboard('{Escape}');
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
  await expect.element(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await panel.getByRole('button', {name: 'Remove idle'}).click();
  await expect.element(panel.getByRole('listitem')).not.toBeInTheDocument();
  await expect.element(panel.getByRole('heading', {name: 'Dependencies', exact: true})).toHaveFocus();
  await vi.waitFor(async () => expect((await host.store.readSaved(ID))?.text).not.toContain('idle ='), {
    timeout: CHECK_MS
  });
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('button', {name: 'Dependencies', exact: true})).toHaveFocus();
});

test('keeps an imported notebook’s title, cell links and destination, and explains a missing notebook', async () => {
  await resizeViewport(1700);
  const snapshot = {
    source: STARS_TEXT,
    manifest: [],
    sha256: await computePublishedNotebookHash(STARS_TEXT, [])
  };
  const base = createMemoryHost({
    sandboxOrigin: 'http://sandbox.localhost:1',
    notebooks: {[IMPORTER_ID]: IMPORTER_TEXT},
    resolve: specifier =>
      Promise.resolve(
        specifier === 'typerion:examples/stars' ? {kind: 'notebook', snapshot} : {kind: 'missing'}
      )
  });
  const host: EditorHost = {
    ...base,
    paths: {
      ...base.paths,
      node: specifier => (specifier === 'typerion:examples/stars' ? '/examples/stars' : undefined)
    }
  };
  const screen = await renderDraft(host, IMPORTER_ID);

  // A notebook the library lacks keeps TypeScript's own error at its import, so nothing here fails.
  await expect.element(screen.getByRole('list', {name: 'Type errors'}), {timeout: CHECK_MS}).toBeVisible();
  await screen.getByRole('button', {name: 'Dependencies', exact: true}).click();
  const notebooks = screen
    .getByRole('region', {name: 'Dependencies', exact: true})
    .getByRole('list', {name: 'Notebooks and constants'});
  const stars = notebooks.getByRole('listitem').filter({hasText: /^examples\/stars/});
  await expect.element(stars.getByText('The colors of stars', {exact: true})).toBeVisible();
  await expect
    .element(stars.getByRole('link', {name: 'star-colors', exact: true}))
    .toHaveAttribute('href', '#cell-star-colors');
  await expect
    .element(stars.getByRole('link', {name: 'Open examples/stars (opens in a new tab)'}))
    .toHaveAttribute('href', '/examples/stars');

  const missing = notebooks.getByRole('listitem').filter({hasText: /^examples\/no-such-notebook/});
  await expect.element(missing.getByText('Not found', {exact: true})).toBeVisible();
  await expect
    .element(
      missing.getByText('There’s nothing to import at examples/no-such-notebook.', {
        exact: true
      })
    )
    .toBeVisible();
  await expect.element(missing.getByRole('link', {name: /^Open /})).not.toBeInTheDocument();
});

test.each([1700, 390])(
  'notebook references share package geometry and keep cell navigation at %s px',
  async width => {
    await resizeViewport(width);
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1', notebooks: {[ID]: TEXT}});
    const cellNames = ['forecast-client', 'system', 'kepler'];
    const dependencies: Dependencies = {
      label: 'Dependencies',
      rows: [
        {
          source: 'npm',
          name: 'three',
          version: '0.186.1',
          cellNames,
          failure: undefined,
          from: undefined,
          origin: 'resolved',
          isUnused: false,
          neededBy: undefined
        }
      ],
      nodes: [
        {
          specifier: 'typerion:constants/astronomy',
          kind: 'constants',
          title: undefined,
          failure: undefined,
          cellNames
        },
        {
          specifier: 'typerion:@milo/a-notebook-with-a-name-that-does-not-fit-the-panel',
          kind: 'notebook',
          title: 'Planetary systems',
          failure: undefined,
          cellNames
        },
        {
          specifier: 'typerion:@milo/unreadable',
          kind: undefined,
          title: undefined,
          failure: 'The notebook source is invalid.',
          cellNames
        }
      ]
    };
    const host: EditorHost = {
      ...base,
      slots: {
        draftAction: (_api, open) => ({id: 'tools', label: 'Tools', onAction: open}),
        draftPanel: props => (
          <DependenciesPanel
            {...props}
            dependencies={dependencies}
            store={base.store}
            readNodePath={specifier =>
              specifier === 'typerion:@milo/unreadable'
                ? undefined
                : `/${specifier.slice('typerion:'.length)}`
            }
          />
        )
      }
    };
    const screen = await renderDraft(host, ID);
    const direct = screen.getByRole('button', {name: 'Tools', exact: true});
    if (direct.query() === null) {
      await screen.getByRole('button', {name: 'More actions', exact: true}).click();
      await page.getByRole('menuitem', {name: 'Tools', exact: true}).click();
    } else {
      await direct.click();
    }
    const packages = page.getByRole('list', {name: 'TypeScript packages'});
    await expect.element(packages).toBeVisible();
    await vi.waitFor(() =>
      expect(packages.element().getBoundingClientRect().right).toBeLessThanOrEqual(width)
    );
    const packageRow = packages.getByRole('listitem').element();
    const version = packages.getByText('0.186.1', {exact: true}).element();
    const notebooks = page.getByRole('list', {name: 'Notebooks and constants'});
    for (const node of dependencies.nodes) {
      if (node.kind === undefined) {
        continue;
      }
      const name = node.specifier.slice('typerion:'.length);
      const row = notebooks.getByRole('listitem').filter({hasText: name});
      const open = row.getByRole('link', {name: `Open ${name} (opens in a new tab)`, exact: true});
      const packageBox = packageRow.getBoundingClientRect();
      const versionBox = version.getBoundingClientRect();
      const rowBox = row.element().getBoundingClientRect();
      const openBox = open.element().getBoundingClientRect();
      const nameBox = row.getByText(name, {exact: true}).element().getBoundingClientRect();
      expect(openBox.top + openBox.height / 2 - rowBox.top).toBeCloseTo(
        versionBox.top + versionBox.height / 2 - packageBox.top,
        1
      );
      expect(openBox.right).toBeCloseTo(versionBox.right, 1);
      expect(nameBox.right).toBeLessThanOrEqual(openBox.left);
      const label = row.getByText(name, {exact: true});
      await label.hover();
      if (label.element().scrollWidth > label.element().clientWidth) {
        await expect.element(label).toHaveAttribute('title', name);
      } else {
        await expect.element(label).not.toHaveAttribute('title');
      }
      for (const cellName of cellNames) {
        await expect
          .element(row.getByRole('link', {name: cellName, exact: true}))
          .toHaveAttribute('href', `#cell-${cellName}`);
      }
    }
    const constants = notebooks.getByRole('listitem').filter({hasText: 'constants/astronomy'});
    const unreadable = notebooks.getByRole('listitem').filter({hasText: '@milo/unreadable'});
    await expect
      .element(unreadable.getByText('The notebook source is invalid.', {exact: true}))
      .toBeVisible();
    await expect.element(unreadable.getByRole('link', {name: /^Open /})).not.toBeInTheDocument();
    expect(constants.element().getBoundingClientRect().height).toBeCloseTo(
      packageRow.getBoundingClientRect().height,
      1
    );
    await constants.getByRole('link', {name: 'kepler', exact: true}).click();
    await expect.element(notebooks).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#cell-kepler');
  }
);

test('a pinned notebook no cell imports reads as pinned, never as missing, and Remove drops its pin', async () => {
  await resizeViewport(1700);
  const text = TEXT.replace(
    '[npm]\nidle = "1.2.0"',
    `[imports]\n"typerion:examples/stars" = "${'0'.repeat(64)}"`
  );
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1', notebooks: {[ID]: text}});
  const screen = await renderDraft(host, ID);
  // The sandbox is never served, so the line waits on the runtime once the check lands.
  await expect
    .element(screen.getByText('Loading the runtime…', {exact: true}), {timeout: CHECK_MS})
    .toBeVisible();
  await screen.getByRole('button', {name: 'Dependencies, 1 unused', exact: true}).click();
  const panel = screen.getByRole('region', {name: 'Dependencies', exact: true});
  const stars = panel
    .getByRole('list', {name: 'Notebooks and constants'})
    .getByRole('listitem')
    .filter({hasText: /^examples\/stars/});

  await expect.element(stars.getByText('Pinned', {exact: true})).toBeVisible();
  await expect.element(stars.getByText('Not imported by any cell', {exact: true})).toBeVisible();
  await expect.element(stars.getByText(/There’s nothing to import at/)).not.toBeInTheDocument();
  // A second press while the first removal saves does nothing, rather than refusing a second replacement.
  await userEvent.dblClick(stars.getByRole('button', {name: 'Remove examples/stars'}));
  // The page reopens on the saved draft without the pin, and the panel stays open through it.
  await vi.waitFor(async () => expect((await host.store.readSaved(ID))?.text).not.toContain('[imports]'), {
    timeout: CHECK_MS
  });
  await expect.element(screen.getByRole('button', {name: 'Dependencies', exact: true})).toBeVisible();
  await expect.element(stars).not.toBeInTheDocument();
  await expect.element(panel.getByRole('button', {name: 'Add a TypeScript package'})).toBeVisible();
  await expect.element(panel.getByRole('alert')).not.toBeInTheDocument();
});

test('a TypeScript notebook shows only its section, names what a resolved pin is for, and removes every unused pin at once', async () => {
  await resizeViewport(1700);
  const text = TEXT.replace(
    'idle = "1.2.0"',
    'idle = "1.2.0"\nspare = "2.0.0"\n\n[resolved.npm]\nhelper = "1.0.0"'
  );
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1', notebooks: {[ID]: text}});
  const screen = await renderDraft(host, ID);
  const button = screen.getByRole('button', {name: 'Dependencies, 2 unused', exact: true});
  await expect.element(button, {timeout: CHECK_MS}).toBeVisible();
  await button.click();
  const panel = screen.getByRole('region', {name: 'Dependencies', exact: true});

  await expect.element(panel.getByRole('button', {name: '1 sub-dependencies'})).toBeVisible();
  await expect.element(panel.getByRole('heading', {name: 'TypeScript', exact: true})).toBeVisible();
  await expect.element(panel.getByRole('heading', {name: 'Python', exact: true})).not.toBeInTheDocument();
  await expect.element(panel.getByRole('heading', {name: 'R', exact: true})).not.toBeInTheDocument();
  await expect.element(panel.getByText('helper', {exact: true})).not.toBeInTheDocument();
  const disclosure = panel.getByRole('button', {name: '1 sub-dependencies'});
  const directName = panel.getByText('idle', {exact: true}).element();
  const directVersion = directName.nextElementSibling!;
  const before = directName.getBoundingClientRect().toJSON();
  await disclosure.click();
  await expect.element(panel.getByText('helper', {exact: true})).toBeVisible();
  const nestedName = panel.getByText('helper', {exact: true}).element();
  const nestedVersion = nestedName.nextElementSibling!;
  expect(nestedName.getBoundingClientRect().left - before.left).toBe(16);
  expect(nestedVersion.getBoundingClientRect().right).toBeCloseTo(
    directVersion.getBoundingClientRect().right,
    2
  );
  expect(directName.getBoundingClientRect().toJSON()).toEqual(before);
  await disclosure.click();
  await expect.element(panel.getByText('helper', {exact: true})).not.toBeInTheDocument();
  await panel.getByRole('button', {name: 'Remove unused', exact: true}).click();
  await expect.element(panel.getByRole('button', {name: /^Remove/})).not.toBeInTheDocument();
  await vi.waitFor(
    async () => {
      const saved = (await host.store.readSaved(ID))?.text;
      expect(saved).not.toContain('idle =');
      expect(saved).not.toContain('spare =');
      expect(saved).toContain('helper = "1.0.0"');
    },
    {timeout: CHECK_MS}
  );
});

test('each nested Python package aligns its Needed by line with its name', async () => {
  await resizeViewport(1700);
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1', notebooks: {[ID]: TEXT}});
  const dependencies: Dependencies = {
    label: 'Dependencies',
    nodes: [],
    rows: ['narwhals', 'packaging'].map(name => ({
      source: 'pypi',
      name,
      version: '1.0.0',
      cellNames: [],
      failure: undefined,
      from: undefined,
      origin: 'resolved',
      isUnused: false,
      neededBy: ['plotly']
    }))
  };
  const host: EditorHost = {
    ...base,
    slots: {
      draftAction: (_api, open) => ({id: 'tools', label: 'Tools', onAction: open}),
      draftPanel: props => (
        <DependenciesPanel
          {...props}
          dependencies={dependencies}
          store={base.store}
          readNodePath={() => undefined}
        />
      )
    }
  };
  const screen = await renderDraft(host, ID);
  await screen.getByRole('button', {name: 'Tools', exact: true}).click();
  await screen.getByRole('button', {name: '2 sub-dependencies', exact: true}).click();
  const list = screen.getByRole('list', {name: 'Python sub-dependencies'});
  for (const packageName of ['narwhals', 'packaging']) {
    const name = list.getByText(packageName, {exact: true}).element();
    const row = name.parentElement!;
    const meta = row.querySelector('p')!;
    expect(meta.textContent).toBe('Needed by plotly');
    expect(meta.getBoundingClientRect().left).toBe(name.getBoundingClientRect().left);
  }
  await page.screenshot();
});

test.each([1700, 390].flatMap(width => ['light', 'dark'].map(theme => ({width, theme}))))(
  'dependency rows stay compact at $width px in $theme',
  async ({width, theme}) => {
    await resizeViewport(width);
    document.documentElement.className = theme;
    onTestFinished(() => {
      document.documentElement.className = '';
    });
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1', notebooks: {[ID]: TEXT}});
    const dependencies: Dependencies = {
      label: 'Dependencies',
      nodes: [],
      rows: Array.from({length: 61}, (_, index) => ({
        source: 'cran',
        name: index === 0 ? 'base64enc' : `package-${index}`,
        version: '1.0.0',
        cellNames: [],
        failure: undefined,
        from: undefined,
        origin: 'resolved',
        isUnused: false,
        neededBy: ['plotly']
      }))
    };
    const host: EditorHost = {
      ...base,
      slots: {
        draftAction: (_api, open) => ({id: 'tools', label: 'Tools', onAction: open}),
        draftPanel: props => (
          <DependenciesPanel
            {...props}
            dependencies={dependencies}
            store={base.store}
            readNodePath={() => undefined}
          />
        )
      }
    };
    const screen = await renderDraft(host, ID);
    const tools = screen.getByRole('button', {name: 'Tools', exact: true});
    if (tools.query() === null) {
      await screen.getByRole('button', {name: 'More actions', exact: true}).click();
      await page.getByRole('menuitem', {name: 'Tools', exact: true}).click();
    } else {
      await tools.click();
    }
    await page.getByRole('button', {name: '61 sub-dependencies', exact: true}).click();
    const list = page.getByRole('list', {name: 'R sub-dependencies'});
    const first = list.getByRole('listitem').nth(0).element();
    const second = list.getByRole('listitem').nth(1).element();
    const name = list.getByText('base64enc', {exact: true});
    await name.hover();
    const pitch = second.getBoundingClientRect().top - first.getBoundingClientRect().top;
    const metadata = first.querySelector('p')!.getBoundingClientRect();
    const nameBox = name.element().getBoundingClientRect();
    const innerGap = metadata.top - nameBox.bottom;
    const outerGap = second.getBoundingClientRect().top - metadata.bottom;
    expect(pitch).toBeLessThanOrEqual(60);
    expect(innerGap).toBeGreaterThanOrEqual(2);
    expect(innerGap).toBeLessThanOrEqual(4);
    expect(outerGap).toBeGreaterThan(innerGap);
    expect(name.element().hasAttribute('title')).toBe(false);
    const panel = list.element().closest('section[aria-labelledby], [role="dialog"]')!;
    expect((await axe.run(panel)).violations).toEqual([]);
  }
);

test('the core and host panels open one at a time and keep the active opener', async () => {
  const {screen} = await openPanelDraft('host');
  const button = screen.getByRole('button', {name: /^Dependencies/});
  await button.click();
  await expect.element(screen.getByRole('region', {name: 'Dependencies', exact: true})).toBeVisible();
  const tools = screen.getByRole('button', {name: 'Tools', exact: true});
  await tools.click();
  await expect
    .element(screen.getByRole('region', {name: 'Dependencies', exact: true}))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole('heading', {name: 'Notebook tools'})).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await expect.element(tools).toHaveFocus();
  await button.click();
  await expect.element(screen.getByRole('heading', {name: 'Dependencies', exact: true})).toHaveFocus();
});

test('on a narrow window the notebooks drawer closes the panel’s sheet, so the two never stack', async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(LINUX_WEBKIT.platform);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(LINUX_WEBKIT.userAgent);
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const {screen} = await openPanelDraft('core');
  await resizeViewport(NARROW_PX);
  const direct = page.getByRole('button', {name: /^Dependencies/});
  if (direct.query() === null) {
    await userEvent.click(page.getByRole('button', {name: 'More actions', exact: true}));
    await userEvent.click(page.getByRole('menuitem', {name: /^Dependencies/}));
  } else {
    await userEvent.click(direct);
  }
  const sheet = screen.getByRole('dialog', {name: 'Dependencies'});
  await expect.element(sheet).toBeVisible();

  const modifier = resolveModifier('Mod', readKeyboardPlatform());
  await userEvent.keyboard(`{${modifier}>}b{/${modifier}}`);

  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toBeVisible();
  await expect.element(sheet).not.toBeInTheDocument();
});

test('version lists wait for intent, keep their row still, apply a selection, and reuse the cache', async () => {
  const fetchFile = globalThis.fetch;
  const response = createDeferred<Response>();
  const requests = {count: 0};
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('data.jsdelivr.com')) {
      requests.count += 1;
      return response.promise;
    }
    return fetchFile(input, init);
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const {screen, host} = await openPanelDraft('core');
  await screen.getByRole('button', {name: 'Dependencies, 1 unused'}).click();
  const pinned = screen.getByRole('button', {name: 'idle, pinned to 1.2.0. Change version'});
  const before = pinned.element().closest('li')!.getBoundingClientRect().toJSON();
  pinned.element().focus();
  expect(requests.count).toBe(0);
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('menuitem', {name: '1.2.0, pinned'})).toHaveFocus();
  expect(requests.count).toBe(1);
  expect(pinned.element().closest('li')!.getBoundingClientRect().toJSON()).toEqual(before);
  response.resolve(Response.json({versions: [{version: '1.2.0'}, {version: '1.1.0'}]}));
  await expect.element(page.getByRole('menuitem', {name: '1.1.0', exact: true})).toBeVisible();
  expect(pinned.element().closest('li')!.getBoundingClientRect().toJSON()).toEqual(before);
  await page.getByRole('menuitem', {name: '1.1.0', exact: true}).click();
  await vi.waitFor(async () => expect((await host.store.readSaved(ID))?.text).toContain('idle = "1.1.0"'), {
    timeout: CHECK_MS
  });
  await userEvent.keyboard('{Escape}');
  await screen.getByRole('button', {name: 'Dependencies, 1 unused'}).click();
  const reopened = screen.getByRole('button', {name: 'idle, pinned to 1.1.0. Change version'});
  await expect.element(reopened).toHaveTextContent('1.1.0');
  await reopened.click();
  await expect.element(page.getByRole('menuitem', {name: '1.2.0', exact: true})).toBeVisible();
  expect(requests.count).toBe(1);
});

test('Find and Cancel leave the lock alone, Pin preserves newer edits, and an existing pin cannot be overwritten', async () => {
  const fetchFile = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('data.jsdelivr.com')) {
      return Promise.resolve(Response.json({versions: [{version: '2.0.0'}, {version: '1.0.0'}]}));
    }
    return fetchFile(input, init);
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const {screen, host} = await openPanelDraft('core');
  await screen.getByRole('button', {name: 'Dependencies, 1 unused'}).click();
  const add = screen.getByRole('button', {name: 'Add a TypeScript package'});
  const rows = screen.getByRole('list', {name: 'TypeScript packages'});
  const before = rows.element().getBoundingClientRect().toJSON();
  await add.click();
  const form = screen.getByRole('form', {name: 'Add a package'});
  await expect.element(form.getByRole('textbox', {name: 'Name'})).toHaveFocus();
  expect(rows.element().getBoundingClientRect().toJSON()).toEqual(before);
  await form.getByRole('textbox', {name: 'Name'}).fill('fresh');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await expect.element(form.getByRole('button', {name: 'Pin fresh'})).toBeVisible();
  expect((await host.store.readSaved(ID))?.text).not.toContain('fresh =');
  await form.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect.element(add).toHaveFocus();
  expect(rows.element().getBoundingClientRect().toJSON()).toEqual(before);
  await add.click();
  await form.getByRole('textbox', {name: 'Name'}).fill('fresh');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await userEvent.selectOptions(form.getByRole('combobox', {name: 'Version'}), '1.0.0');
  const title = screen.getByRole('textbox', {name: 'Title'}).element();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
    title,
    'Changed during lookup'
  );
  title.dispatchEvent(new Event('input', {bubbles: true}));
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Changed during lookup');
  await form.getByRole('button', {name: 'Pin fresh'}).click();
  await expect.element(add).toHaveFocus();
  await vi.waitFor(
    async () => {
      const text = (await host.store.readSaved(ID))?.text;
      expect(text).toContain('Changed during lookup');
      expect(text).toContain('fresh = "1.0.0"');
      expect(text).toContain('idle = "1.2.0"');
    },
    {timeout: CHECK_MS}
  );
  await add.click();
  await form.getByRole('textbox', {name: 'Name'}).fill('fresh');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await form.getByRole('button', {name: 'Pin fresh'}).click();
  await expect.element(form.getByRole('alert')).toBeVisible();
  expect((await host.store.readSaved(ID))?.text).toContain('fresh = "1.0.0"');
});

test.each([1700, 390])('the Add field focus ring clears both buttons at %s px', async width => {
  const {screen} = await openPanelDraft('core');
  await resizeViewport(width);
  const direct = page.getByRole('button', {name: /^Dependencies/});
  if (direct.query() === null) {
    await screen.getByRole('button', {name: 'More actions', exact: true}).click();
    await page.getByRole('menuitem', {name: /^Dependencies/}).click();
  } else {
    await direct.click();
  }
  if (width === NARROW_PX) {
    const sheet = screen.getByRole('dialog', {name: 'Dependencies', exact: true});
    await expect
      .poll(() => {
        const panel = sheet.element();
        return (
          panel.closest('[data-entering]') === null &&
          Math.abs(panel.getBoundingClientRect().right - width) < SHEET_EDGE_SLOP_PX
        );
      })
      .toBe(true);
  }
  await screen.getByRole('button', {name: 'Add a TypeScript package'}).click();
  const form = screen.getByRole('form', {name: 'Add a package'});
  const field = form.getByRole('textbox', {name: 'Name'});
  await expect.element(field).toHaveFocus();
  const input = field.element();
  const style = getComputedStyle(input);
  expect(style.outlineStyle).toBe('solid');
  const ringEdge =
    input.getBoundingClientRect().bottom + parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
  for (const name of ['Find', 'Cancel']) {
    const button = form.getByRole('button', {name, exact: true}).element();
    expect(button.getBoundingClientRect().top - ringEdge).toBeGreaterThanOrEqual(4);
  }
});

/*
 * Helpers.
 */

/** @sideEffect Renders the real draft with an unused pin that needs no registry access. */
async function openPanelDraft(mode: 'core' | 'host') {
  await resizeViewport(1700);
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1', notebooks: {[ID]: TEXT}});
  const slots =
    mode === 'core'
      ? undefined
      : {
          draftAction: (_api: DraftPanelProps['api'], open: () => void) => ({
            id: 'tools',
            label: 'Tools',
            onAction: open
          }),
          draftPanel: ToolsPanel
        };
  const host = {...base, slots};
  const screen = await renderDraft(host, ID);
  return {screen, host};
}

async function renderDraft(host: EditorHost, id: string) {
  host.navigate(host.paths.edit(id));
  const queryClient = new QueryClient();
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={id}>
        <DraftPage id={id} />
      </AppShell>
    </AppProvider>
  );
  onTestFinished(async () => {
    await screen.unmount();
    queryClient.clear();
  });
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  return screen;
}

function ToolsPanel({isOpen, onClose}: DraftPanelProps) {
  return (
    <SidePanel title="Notebook tools" isOpen={isOpen} onClose={onClose}>
      <p>Tools</p>
    </SidePanel>
  );
}
