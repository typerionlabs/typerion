import '#/index.css';
import {EditorView} from '@codemirror/view';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import axe from 'axe-core';
import {StrictMode, useRef, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import type * as CellAuthoringModule from '#/cellAuthoring.ts';
import {createCellAuthoring} from '#/cellAuthoring.ts';
import {FOLLOW_QUIET_MS} from '#/draftFollow.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import {createEditorRegistry} from '#/editorRegistry.ts';
import {pressRunAll} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {createFollowedHost, withCellSource} from '#/savedInstall.fixture.ts';
import {useSavedInstall} from '#/savedInstall.ts';
import {createEditorStore} from '#/state/store.ts';
import type {NotebookStore} from '#/types/host.ts';
import {readInspectedValue} from '#/valueInspector.fixture.ts';

vi.mock('#/cellAuthoring.ts', {spy: true});

/*
 * Constants.
 */

const ID = 'followed';
const LOAD_TIMEOUT_MS = 30_000;
const FOLLOW_TIMEOUT_MS = FOLLOW_QUIET_MS * 6;
const TEST_TIMEOUT_MS = 150_000;
const SCROLL_TOLERANCE_PX = 1;
const EDITED_SINCE_RUN = /edited since|Edited/;

/** Lines in each tall cell, so the page scrolls well past its first cell. */
const TALL_LINES = 30;

const DATA_NOTEBOOK = `---
typerion: 1
title: 'Followed'
summary: ''
---

\`\`\`ts {#first}
export const first = 1;
\`\`\`

\`\`\`csv {#table}
name,count
alpha,1
beta,2
\`\`\`
`;

const REMOVED_SENTENCE = /was removed/;

const STALE_PREVIEW = 'This notebook changed after this preview was made.';

const STARS_PATH = 'data/stars.csv';

const STARS_BYTES = new TextEncoder().encode('name,Vega');

/** A cell that reads the notebook's one file, which no cell before it names, so no earlier run loaded it. */
const READ_STARS = `export const stars = await (await fetch('${STARS_PATH}')).text();`;

const SLIDER_SOURCE = [
  "import {slider} from 'typerion:input';",
  "export const amount = slider({label: 'Amount', min: 0, max: 10, step: 1, value: 5});",
  'export const seen = amount.get();'
].join('\n');

/*
 * Tests.
 */

test(
  'an in-place follow runs renewed cells and their readers while keeping untouched outputs and controls',
  async () => {
    const {store, saveAsAgent} = await renderFollowed([
      ['controls', SLIDER_SOURCE],
      ['unrelated', 'export const identity = crypto.randomUUID();'],
      ['changed', 'export const value = 1;'],
      ['reads-changed', "import {value} from 'cell:changed'; export const doubled = value * 2;"]
    ]);
    await waitForExport('controls', 'seen', '5');
    await waitForExport('changed', 'value', '1');
    const identity = readExport('unrelated', 'identity');
    const untouchedOutput = readExportsGroup('unrelated');
    await nudgeAmount(2);
    await waitForExport('controls', 'seen', '7');
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });

    await saveAsAgent(notebook => {
      const changed = withCellSource(notebook, 'changed', 'export const value = 2;');
      return {...changed, title: 'Followed, revised', cells: [...changed.cells, createAddedCell()]};
    });
    const save = vi.spyOn(store, 'save');
    await expect
      .poll(() => readSource('changed'), {timeout: FOLLOW_TIMEOUT_MS})
      .toBe('export const value = 2;');

    await expect.element(page.getByRole('article', {name: 'Cell added'})).toBeVisible();
    await expect.element(page.getByRole('textbox', {name: 'Title'})).toHaveValue('Followed, revised');
    await waitForExport('changed', 'value', '2');
    await waitForExport('reads-changed', 'doubled', '4');
    await waitForExport('added', 'extra', '3');
    await expect.poll(() => checkIsEditedSinceRun('changed')).toBe(false);
    expect(readExportsGroup('unrelated')).toBe(untouchedOutput);
    expect(readExport('unrelated', 'identity')).toBe(identity);
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    expect(readExport('controls', 'seen')).toBe('7');
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);
    expect(save).not.toHaveBeenCalled();
  },
  TEST_TIMEOUT_MS
);

test(
  'undo after a follow leaves a replaced cell as installed, still undoes work elsewhere, and saves over the installed version',
  async () => {
    const {store, saveAsAgent} = await renderFollowed([
      ['first', 'export const a = 1;'],
      ['second', 'export const b = 1;']
    ]);
    await typeAtEnd('first', ' // mine');
    await typeAtEnd('second', ' // also mine');
    await expect
      .poll(async () => (await store.readSaved(ID))?.savedText, {timeout: SAVE_DELAY_MS * 4})
      .toContain('also mine');
    const save = vi.spyOn(store, 'save');
    const installed = 'export const a = 2;';
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const version = await saveAsAgent(notebook => withCellSource(notebook, 'first', installed));
    await expect.poll(() => readSource('first'), {timeout: FOLLOW_TIMEOUT_MS}).toBe(installed);
    save.mockClear();
    await userEvent.click(readContent('first'));
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
    await userEvent.keyboard('{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}');

    expect(readSource('first')).toBe(installed);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);
    expect(save).not.toHaveBeenCalled();
    vi.useRealTimers();
    await userEvent.click(readContent('second'));
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
    expect(readSource('second')).toBe('export const b = 1;');
    await expect.poll(() => save.mock.lastCall?.[2], {timeout: SAVE_DELAY_MS * 4}).toBe(version);
  },
  TEST_TIMEOUT_MS
);

test(
  'scroll, focus, the caret and Preview hold across an in-place follow',
  async () => {
    const {store, saveAsAgent} = await renderFollowed(createTallCells(['first', 'second', 'third']));
    await waitForTallRun(['first', 'second', 'third']);
    const content = await waitForContent('third');
    await userEvent.click(content);
    readView('third').dispatch({selection: {anchor: 4, head: 9}});
    content.scrollIntoView({block: 'center'});
    const scrollY = window.scrollY;
    const top = content.getBoundingClientRect().top;
    expect(scrollY).toBeGreaterThan(0);

    const installed = readTallSource('first', 2);
    await saveAsAgent(notebook => withCellSource(notebook, 'first', installed));
    await expect.poll(() => readSource('first'), {timeout: FOLLOW_TIMEOUT_MS}).toBe(installed);

    expect(document.activeElement).toBe(content);
    expect(readView('third').state.selection.main).toMatchObject({anchor: 4, head: 9});
    expect(Math.abs(content.getBoundingClientRect().top - top)).toBeLessThanOrEqual(SCROLL_TOLERANCE_PX);
    await selectMode('Preview');
    await expect.element(page.getByRole('textbox', {name: 'Source of cell first'})).not.toBeInTheDocument();
    const runtime = page.getByTitle('Notebook runtime').element();
    const reads = vi.spyOn(store, 'readSaved');
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });

    await saveAsAgent(notebook => withCellSource(notebook, 'second', readTallSource('second', 2)));
    await expect.poll(() => reads.mock.calls.length, {timeout: FOLLOW_TIMEOUT_MS}).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);

    await expectPreviewMode();
    expect(page.getByTitle('Notebook runtime').element()).toBe(runtime);
    vi.useRealTimers();
    await selectMode('Edit');
    await expect
      .poll(() => readSource('second'), {timeout: LOAD_TIMEOUT_MS})
      .toBe(readTallSource('second', 2));
  },
  TEST_TIMEOUT_MS
);

test(
  'a follow that removes the focused cell passes focus to the name of the cell now in its place, where keys change no source',
  async () => {
    const {saveAsAgent} = await renderFollowed(createTallCells(['first', 'second', 'third']));
    const content = await waitForContent('second');
    await userEvent.click(content);
    content.scrollIntoView({block: 'center'});
    const scrollY = window.scrollY;
    await waitForContent('third');

    await saveAsAgent(notebook => ({
      ...notebook,
      cells: notebook.cells.filter(cell => cell.name !== 'second')
    }));
    await expect
      .element(page.getByRole('article', {name: 'Cell second'}), {timeout: FOLLOW_TIMEOUT_MS})
      .not.toBeInTheDocument();

    const third = page.getByRole('article', {name: 'Cell third'});
    await expect.element(third.getByRole('button', {name: 'third', exact: true})).toHaveFocus();
    expect(Math.abs(window.scrollY - scrollY)).toBeLessThanOrEqual(SCROLL_TOLERANCE_PX);
    await expect
      .poll(() => document.querySelector('[data-live-announcer]')?.textContent)
      .toContain('Cell second was removed, so focus moved to cell third.');
    const sources = ['first', 'third'].map(cellName => readView(cellName).state.doc.toString());
    await userEvent.keyboard('x{Enter}');
    expect(['first', 'third'].map(cellName => readView(cellName).state.doc.toString())).toEqual(sources);
  },
  TEST_TIMEOUT_MS
);

test.each([
  {gone: 'the middle cell', focused: 'second', kept: ['first', 'third'], to: 'third', moved: 'cell third'},
  {gone: 'the last cell', focused: 'third', kept: ['first', 'second'], to: 'second', moved: 'cell second'},
  // With no cell left, focus goes to the first way to add one, as deleting the last cell does.
  {gone: 'every cell', focused: 'second', kept: [], to: 'Add a Text cell', moved: undefined}
] as const)(
  'a rebuild that drops the focused cell, $gone, puts focus where an install would, and keys change no source',
  async ({focused, kept, to, moved}) => {
    const {saveAsAgent} = await renderFollowed(createTallCells(['first', 'second', 'third']));
    await userEvent.click(await waitForContent(focused));
    const runtime = page.getByTitle('Notebook runtime').element();

    await saveAsAgent(notebook => ({
      ...notebook,
      frontMatter: {...notebook.frontMatter, theme: 'dark'},
      cells: notebook.cells.filter(cell => (kept as readonly string[]).includes(cell.name))
    }));
    await expect
      .poll(() => page.getByTitle('Notebook runtime').element(), {timeout: FOLLOW_TIMEOUT_MS})
      .not.toBe(runtime);

    await expect
      .element(page.getByRole('button', {name: to, exact: true}), {timeout: LOAD_TIMEOUT_MS})
      .toHaveFocus();
    const announcement = moved === undefined ? `Cell ${focused} was removed.` : `so focus moved to ${moved}.`;
    await expect
      .poll(() => document.querySelector('[data-live-announcer]')?.textContent)
      .toContain(announcement);
    if (kept.length === 0) {
      return;
    }
    for (const cellName of kept) {
      await waitForContent(cellName);
    }
    await expect.element(page.getByRole('button', {name: to, exact: true})).toHaveFocus();
    const sources = kept.map(cellName => readView(cellName).state.doc.toString());
    await userEvent.keyboard('x{Enter}');
    expect(kept.map(cellName => readView(cellName).state.doc.toString())).toEqual(sources);
  },
  TEST_TIMEOUT_MS
);

test(
  'a rebuild restores the scroll, the focused cell and its selection, and Preview',
  async () => {
    const {saveAsAgent} = await renderFollowed(createTallCells(['first', 'second', 'third']));
    await waitForTallRun(['first', 'second', 'third']);
    const content = await waitForContent('third');
    await userEvent.click(content);
    readView('third').dispatch({selection: {anchor: 9, head: 4}});
    content.scrollIntoView({block: 'center'});
    const scrollY = window.scrollY;
    const runtime = page.getByTitle('Notebook runtime').element();

    await saveAsAgent(notebook => ({...notebook, frontMatter: {...notebook.frontMatter, theme: 'dark'}}));
    await expect
      .poll(() => page.getByTitle('Notebook runtime').element(), {timeout: FOLLOW_TIMEOUT_MS})
      .not.toBe(runtime);

    await vi.waitFor(() => expect(document.activeElement).toBe(readContent('third')), {
      timeout: LOAD_TIMEOUT_MS
    });
    expect(document.activeElement).not.toBe(content);
    expect(readView('third').state.selection.main).toMatchObject({anchor: 9, head: 4});
    // The hold puts the page back as each scroll lands, which a check between the two would see.
    await expect.poll(() => Math.abs(window.scrollY - scrollY)).toBeLessThanOrEqual(SCROLL_TOLERANCE_PX);
    await selectMode('Preview');
    await expect.element(page.getByRole('textbox', {name: 'Source of cell first'})).not.toBeInTheDocument();
    const previewed = page.getByTitle('Notebook runtime').element();

    await saveAsAgent(notebook => ({...notebook, frontMatter: {...notebook.frontMatter, theme: 'light'}}));
    await expect
      .poll(() => page.getByTitle('Notebook runtime').element(), {timeout: FOLLOW_TIMEOUT_MS})
      .not.toBe(previewed);

    await expectPreviewMode({timeout: LOAD_TIMEOUT_MS});
    await expect.element(page.getByRole('textbox', {name: 'Source of cell first'})).not.toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test(
  'after an in-place follow, a cell reading a file asks the store at the installed version',
  async () => {
    const {text, sha256} = await writeStarsNotebook();
    const {store, saveAsAgent} = await renderFollowedText(text);
    await waitForExport('reader', 'before', '1');
    const runtime = page.getByTitle('Notebook runtime').element();
    const reads = answerStars(store);

    const installed = await saveAsAgent(notebook => withCellSource(notebook, 'reader', READ_STARS));
    await expect.poll(() => readSource('reader'), {timeout: FOLLOW_TIMEOUT_MS}).toBe(READ_STARS);
    expect(page.getByTitle('Notebook runtime').element()).toBe(runtime);
    await pressRunAll();

    await expect.poll(() => reads.mock.calls.length, {timeout: LOAD_TIMEOUT_MS}).toBeGreaterThan(0);
    expect(reads.mock.calls).toEqual([[ID, installed, sha256]]);
  },
  TEST_TIMEOUT_MS
);

test(
  'after a follow that rebuilds, a cell reading a file asks the store at the rebuilt version',
  async () => {
    const {text, sha256} = await writeStarsNotebook();
    const {store, saveAsAgent} = await renderFollowedText(text);
    await waitForExport('reader', 'before', '1');
    const runtime = page.getByTitle('Notebook runtime').element();
    const reads = answerStars(store);

    const rebuilt = await saveAsAgent(notebook => ({
      ...withCellSource(notebook, 'reader', READ_STARS),
      frontMatter: {...notebook.frontMatter, theme: 'dark'}
    }));
    await expect
      .poll(() => page.getByTitle('Notebook runtime').element(), {timeout: FOLLOW_TIMEOUT_MS})
      .not.toBe(runtime);

    await expect.poll(() => reads.mock.calls.length, {timeout: LOAD_TIMEOUT_MS}).toBeGreaterThan(0);
    expect(reads.mock.calls).toEqual([[ID, rebuilt, sha256]]);
  },
  TEST_TIMEOUT_MS
);

test(
  "an agent switching a cell's read parts keeps its output element and its control's value",
  async () => {
    const {saveAsAgent} = await renderFollowed([['controls', SLIDER_SOURCE]]);
    await waitForExport('controls', 'seen', '5');
    const output = readExportsGroup('controls');
    await nudgeAmount(2);
    await waitForExport('controls', 'seen', '7');

    await saveAsAgent(notebook => ({
      ...notebook,
      title: 'Code only',
      cells: notebook.cells.map(cell => ({...cell, read: ['code' as const]}))
    }));
    await expect
      .element(page.getByRole('textbox', {name: 'Title'}), {timeout: FOLLOW_TIMEOUT_MS})
      .toHaveValue('Code only');

    expect(readExportsGroup('controls')).toBe(output);
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    expect(readExport('controls', 'seen')).toBe('7');
    await selectMode('Preview');
    await expect.element(page.getByRole('group', {name: 'TypeScript source', exact: true})).toBeVisible();
    await expect.element(page.getByRole('slider', {name: 'Amount'})).not.toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test(
  'a focused cell recast under its own name keeps the focus in its new editor, and announces nothing',
  async () => {
    const {saveAsAgent} = await renderFollowed([
      ['first', 'export const first = 1;'],
      ['second', 'export const second = 1;']
    ]);
    const content = await waitForContent('second');
    await userEvent.click(content);
    const announced = watchAnnouncements();

    await saveAsAgent(notebook => ({
      ...notebook,
      cells: notebook.cells.map(cell =>
        cell.name === 'second' ? {...cell, language: 'py' as const, source: 'second = 2'} : cell
      )
    }));
    await expect.poll(() => readSource('second'), {timeout: FOLLOW_TIMEOUT_MS}).toBe('second = 2');

    await vi.waitFor(() => expect(document.activeElement).toBe(readContent('second')));
    expect(document.activeElement).not.toBe(content);
    expect(announced).not.toContainEqual(expect.stringMatching(REMOVED_SENTENCE));
  },
  TEST_TIMEOUT_MS
);

test(
  'a focused data cell whose columns change keeps the focus, and announces nothing',
  async () => {
    const {saveAsAgent} = await renderFollowedText(DATA_NOTEBOOK);
    const table = page.getByRole('article', {name: 'Cell table'});
    await userEvent.click(table.getByRole('gridcell').first());
    const grid = await vi.waitFor(() => {
      const found = table.element().querySelector('[role="grid"]');
      expect(found?.contains(document.activeElement)).toBe(true);
      return found;
    });
    const announced = watchAnnouncements();

    await saveAsAgent(notebook => ({
      ...notebook,
      cells: notebook.cells.map(cell => (cell.language === 'data' ? {...cell, key: 'name'} : cell))
    }));
    await vi.waitFor(() => expect(table.element().querySelector('[role="grid"]')).not.toBe(grid), {
      timeout: FOLLOW_TIMEOUT_MS
    });

    await vi.waitFor(() =>
      expect(table.element().querySelector('[role="grid"]')?.contains(document.activeElement)).toBe(true)
    );
    expect(announced).not.toContainEqual(expect.stringMatching(REMOVED_SENTENCE));
  },
  TEST_TIMEOUT_MS
);

test(
  'an install that throws partway rebuilds from the saved version instead of leaving it half done',
  async () => {
    const {saveAsAgent} = await renderFollowed([['first', 'export const first = 1;']]);
    await waitForExport('first', 'first', '1');
    const runtime = page.getByTitle('Notebook runtime').element();
    const actual = await vi.importActual<typeof CellAuthoringModule>('#/cellAuthoring.ts');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onTestFinished(() => logged.mockRestore());
    vi.mocked(createCellAuthoring).mockImplementationOnce(authoringPage => ({
      ...actual.createCellAuthoring(authoringPage),
      insert: () => {
        throw new Error('An injected failure partway through the install.');
      }
    }));

    await saveAsAgent(notebook => ({
      ...withCellSource(notebook, 'first', 'export const first = 2;'),
      cells: [...withCellSource(notebook, 'first', 'export const first = 2;').cells, createAddedCell()]
    }));
    await expect
      .poll(() => page.getByTitle('Notebook runtime').element(), {timeout: FOLLOW_TIMEOUT_MS})
      .not.toBe(runtime);

    await expect.poll(() => readSource('first'), {timeout: LOAD_TIMEOUT_MS}).toBe('export const first = 2;');
    await expect.element(page.getByRole('article', {name: 'Cell added'})).toBeVisible();
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'A newer saved version could not be installed in place, so the notebook reopens on it.',
      expect.objectContaining({message: 'An injected failure partway through the install.'})
    );
  },
  TEST_TIMEOUT_MS
);

test("a rebuild's scroll hold outlasts an effect React closes and reopens, and ends at the reader's move", async () => {
  const screen = await render(
    <StrictMode>
      <RestoredPage scrollY={600} />
    </StrictMode>
  );
  await expect.poll(() => window.scrollY).toBe(600);

  window.scrollTo({top: 0, behavior: 'instant'});
  await expect.poll(() => window.scrollY).toBe(600);
  window.dispatchEvent(new WheelEvent('wheel'));
  window.scrollTo({top: 0, behavior: 'instant'});
  await new Promise(resolve => requestAnimationFrame(resolve));

  expect(window.scrollY).toBe(0);
  await screen.unmount();
});

test(
  'an idle Preview follows saved edits in place without rerunning unrelated cells or reading unchanged saves',
  async () => {
    const initial = writeTypeScriptNotebook([
      ['first', 'export const first = 1;'],
      ['unrelated', 'export const identity = crypto.randomUUID();']
    ]);
    const {store, saveAsAgent} = await renderFollowedText(
      `${initial}\n<!-- cell article -->\n\n${'A paragraph.\n\n'.repeat(TALL_LINES)}`
    );
    await waitForExport('first', 'first', '1');
    await selectMode('Preview');
    const values = page.getByLabelText('Values of cell first', {exact: true});
    const unrelated = page.getByLabelText('Values of cell unrelated', {exact: true});
    await expect.element(values.getByText('1', {exact: true})).toBeVisible();
    const output = page.getByRole('region', {name: 'Output of cell unrelated', exact: true});
    const kept = output.element();
    const identity = unrelated.element().textContent;
    const prose = page.getByText('A paragraph.', {exact: true}).nth(TALL_LINES - 1);
    await expect.element(prose).toBeVisible();
    prose.element().scrollIntoView({block: 'end'});
    await document.fonts.ready;
    const layout = createDeferred<void>();
    requestAnimationFrame(() => layout.resolve());
    await layout.promise;
    window.scrollTo({top: document.body.scrollHeight, behavior: 'instant'});
    const scrollY = window.scrollY;
    expect(scrollY).toBeGreaterThan(0);
    const reads = vi.spyOn(store, 'readSaved');
    await saveAsAgent(notebook =>
      withCellSource(notebook, 'first', 'export const first = 2; export const extra = 3;')
    );
    await expect.element(values.getByText('2', {exact: true}), {timeout: FOLLOW_TIMEOUT_MS}).toBeVisible();
    expect(output.element()).toBe(kept);
    expect(unrelated.element().textContent).toBe(identity);
    await expect.poll(() => window.scrollY).toBe(scrollY);
    await expect
      .element(page.getByRole('button', {name: 'Update preview', exact: true}))
      .not.toBeInTheDocument();
    await expectPreviewMode();
    const count = reads.mock.calls.length;
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 4);
    expect(reads.mock.calls.length).toBe(count);
  },
  TEST_TIMEOUT_MS
);

test(
  'a selected Preview retains even a removed cell until the reader asks for the saved update',
  async () => {
    const {saveAsAgent} = await renderFollowedText(
      `${writeTypeScriptNotebook([
        ['first', 'export const first = 1;'],
        ['second', 'export const second = 2;']
      ])}\n<!-- cell article -->\n\nSelected prose.\n`
    );
    await waitForExport('first', 'first', '1');
    await selectMode('Preview');
    const values = page.getByLabelText('Values of cell first', {exact: true});
    await expect.element(values.getByText('1', {exact: true})).toBeVisible();
    const range = document.createRange();
    const prose = page.getByText('Selected prose.', {exact: true});
    await expect.element(prose).toBeVisible();
    range.selectNodeContents(prose.element());
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    onTestFinished(() => {
      window.getSelection()?.removeAllRanges();
    });
    const selected = window.getSelection()?.toString();
    expect(selected).toBe('Selected prose.');
    await saveAsAgent(notebook => ({
      ...notebook,
      cells: notebook.cells.filter(cell => cell.name !== 'first')
    }));
    const update = page.getByRole('button', {name: 'Update preview', exact: true});
    await expect.element(update, {timeout: FOLLOW_TIMEOUT_MS}).toBeVisible();
    await expect.element(values.getByText('1', {exact: true})).toBeVisible();
    expect(window.getSelection()?.toString()).toBe(selected);
    window.getSelection()?.removeAllRanges();
    await userEvent.click(update);
    await expect.element(values).not.toBeInTheDocument();
    await expect.element(page.getByLabelText('Values of cell second', {exact: true})).toBeVisible();
  },
  TEST_TIMEOUT_MS
);

test(
  'a Preview with a run in progress waits for Update preview even after that run settles',
  async () => {
    const gate = {shouldHold: false};
    const held = new Set<MessageEvent>();
    const hold = (event: MessageEvent): void => {
      if (!gate.shouldHold) {
        return;
      }
      const kind = event.data?.event?.type;
      if (kind === 'cell-finished' || kind === 'run-finished') {
        held.add(event);
        event.stopImmediatePropagation();
      }
    };
    const release = (): void => {
      window.removeEventListener('message', hold, true);
      for (const event of held) {
        window.dispatchEvent(event);
      }
      held.clear();
    };
    window.addEventListener('message', hold, true);
    onTestFinished(release);
    const {saveAsAgent} = await renderFollowed([['first', 'export const first = 1;']]);
    await waitForExport('first', 'first', '1');
    const values = page.getByLabelText('Values of cell first', {exact: true});
    gate.shouldHold = true;
    await pressRunAll();
    await expect.poll(() => held.size, {timeout: LOAD_TIMEOUT_MS}).toBeGreaterThan(0);
    await selectMode('Preview');
    await saveAsAgent(notebook => withCellSource(notebook, 'first', 'export const first = 2;'));
    await expect.element(values.getByText('1', {exact: true})).toBeVisible();
    release();
    const update = page.getByRole('button', {name: 'Update preview', exact: true});
    await expect.element(update, {timeout: FOLLOW_TIMEOUT_MS}).toBeVisible();
    await expect.element(values.getByText('1', {exact: true})).toBeVisible();
    await expect.element(update).toBeVisible();
    await userEvent.click(update);
    await expect.element(values.getByText('2', {exact: true}), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
  },
  TEST_TIMEOUT_MS
);

test(
  'Preview says once per stale turn that the notebook changed after it, and Update preview brings it up to date',
  async () => {
    const {store, saveAsAgent} = await renderFollowed([
      ['first', 'export const first = 1;'],
      ['controls', SLIDER_SOURCE]
    ]);
    await waitForExport('first', 'first', '1');
    await selectMode('Preview');
    const values = page.getByLabelText('Values of cell first', {exact: true});
    await expect.element(values.getByText('1', {exact: true})).toBeVisible();
    await nudgeAmount(2);
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    // The live announcer speaks the same words, so the line is found by its button.
    const line = page.getByRole('button', {name: 'Update preview', exact: true});
    await expect.element(line).not.toBeInTheDocument();
    const announced = watchAnnouncements();
    const countLines = (): number => announced.filter(message => message === STALE_PREVIEW).length;

    await saveAsAgent(notebook => withCellSource(notebook, 'first', 'export const first = 2;'));
    await expect.element(line, {timeout: FOLLOW_TIMEOUT_MS}).toBeVisible();
    expect(line.element().parentElement?.textContent).toContain(STALE_PREVIEW);
    await expect.poll(countLines).toBe(1);
    const result = await axe.run(line.element().parentElement ?? document.body);
    expect(result.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))).toEqual(
      []
    );
    const reads = vi.spyOn(store, 'readSaved');
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await saveAsAgent(notebook => withCellSource(notebook, 'first', 'export const first = 3;'));
    await expect.poll(() => reads.mock.calls.length, {timeout: FOLLOW_TIMEOUT_MS}).toBeGreaterThan(1);
    await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);
    expect(countLines()).toBe(1);
    await expect.element(values.getByText('1', {exact: true})).toBeVisible();
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    vi.useRealTimers();
    await userEvent.click(line);

    await expect.element(values.getByText('3', {exact: true}), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await expect.element(line).not.toBeInTheDocument();
    await expectPreviewMode();
    await saveAsAgent(notebook => withCellSource(notebook, 'first', 'export const first = 4;'));
    await expect.element(line, {timeout: FOLLOW_TIMEOUT_MS}).toBeVisible();
    await expect.poll(countLines).toBe(2);
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** @sideEffect Uses the folded bar's mode menu, which stays visible at the phone viewport. */
async function selectMode(mode: 'Edit' | 'Preview'): Promise<void> {
  await userEvent.click(page.getByRole('button', {name: 'More actions', exact: true}));
  await userEvent.click(
    page
      .getByRole('menu', {name: 'More actions', exact: true})
      .getByRole('menuitemradio', {name: mode, exact: true})
  );
  if (mode === 'Preview') {
    await expect
      .element(page.getByRole('list', {name: 'Notebook cells', exact: true}), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
  }
}

/** @sideEffect Opens and closes the folded menu to inspect its actual selected mode. */
async function expectPreviewMode(options?: {timeout: number}): Promise<void> {
  await userEvent.click(page.getByRole('button', {name: 'More actions', exact: true}));
  await expect
    .element(
      page
        .getByRole('menu', {name: 'More actions', exact: true})
        .getByRole('menuitemradio', {name: 'Preview', exact: true}),
      options
    )
    .toHaveAttribute('aria-checked', 'true');
  await userEvent.keyboard('{Escape}');
}

/**
 * The editor on a notebook of `cells`, each a TypeScript cell, run in the test's sandbox, with an agent
 * that saves newer versions of it.
 * @sideEffect Renders the page.
 */
async function renderFollowed(cells: readonly (readonly [string, string])[]) {
  return renderFollowedText(writeTypeScriptNotebook(cells));
}

/** @sideEffect Renders the page on `text`, as `renderFollowed` does. */
async function renderFollowedText(text: string) {
  const followed = createFollowedHost({
    id: ID,
    text,
    sandboxOrigin: `http://followed.localhost:${SANDBOX_PORT}`
  });
  const queryClient = new QueryClient();
  onTestFinished(() => queryClient.clear());
  await render(
    <AppProvider host={followed.host} queryClient={queryClient}>
      <DraftPage id={ID} />
    </AppProvider>
  );
  await expect.element(page.getByRole('textbox', {name: 'Title'})).toBeVisible();
  return followed;
}

/** A notebook whose lock lists `STARS_PATH`, with one cell that doesn't read it yet. */
async function writeStarsNotebook(): Promise<{readonly text: string; readonly sha256: string}> {
  const {notebook} = readNotebookFile(writeTypeScriptNotebook([['reader', 'export const before = 1;']]));
  if (notebook === undefined) {
    throw new Error('The stars notebook must read.');
  }
  const sha256 = computeHex(await crypto.subtle.digest('SHA-256', STARS_BYTES));
  return {
    text: writeNotebookFile({...notebook, lock: {...notebook.lock, data: {[STARS_PATH]: sha256}}}),
    sha256
  };
}

/**
 * Answers the store's file reads with the stars file's bytes, as a store that holds them would.
 * @sideEffect Replaces `store.readFile` until the test ends.
 */
function answerStars(store: NotebookStore) {
  const reads = vi
    .spyOn(store, 'readFile')
    .mockImplementation(() => Promise.resolve({kind: 'file', bytes: STARS_BYTES.slice()}));
  onTestFinished(() => reads.mockRestore());
  return reads;
}

function computeHex(digest: ArrayBuffer): string {
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function writeTypeScriptNotebook(cells: readonly (readonly [string, string])[]): string {
  const fences = cells.map(([name, source]) => `\`\`\`ts {#${name}}\n${source}\n\`\`\`\n`);
  return `---\ntyperion: 1\ntitle: 'Followed'\nsummary: ''\n---\n\n${fences.join('\n')}`;
}

/** Cells tall enough that the page scrolls, each exporting its own name. */
function createTallCells(names: readonly string[]): readonly (readonly [string, string])[] {
  return names.map(name => [name, readTallSource(name, 1)]);
}

/** A tall cell's source, exporting `value`, as tall whatever its value. */
function readTallSource(name: string, value: number): string {
  const lines = Array.from({length: TALL_LINES}, (_, line) => `// ${name} ${line}`);
  return [`export const ${name} = ${value};`, ...lines].join('\n');
}

function createAddedCell(): Notebook['cells'][number] {
  return {
    name: 'added',
    language: 'ts',
    source: 'export const extra = 3;',
    read: undefined,
    classes: [],
    attributes: [],
    shell: undefined
  };
}

async function waitForContent(cellName: string): Promise<HTMLElement> {
  return vi.waitFor(() => readContent(cellName), {timeout: LOAD_TIMEOUT_MS});
}

function readContent(cellName: string): HTMLElement {
  const content = document.querySelector<HTMLElement>(`.cm-content[aria-label="Source of cell ${cellName}"]`);
  if (content === null) {
    throw new Error(`The source editor for ${cellName} must be mounted.`);
  }
  return content;
}

function readView(cellName: string): EditorView {
  const view = EditorView.findFromDOM(readContent(cellName));
  if (view === null) {
    throw new Error(`The source editor for ${cellName} must own a CodeMirror view.`);
  }
  return view;
}

function readSource(cellName: string): string | undefined {
  const content = document.querySelector<HTMLElement>(`.cm-content[aria-label="Source of cell ${cellName}"]`);
  return content === null ? undefined : EditorView.findFromDOM(content)?.state.doc.toString();
}

/** @sideEffect Moves focus and types at the end of the cell's source. */
async function typeAtEnd(cellName: string, text: string): Promise<void> {
  await userEvent.click(await waitForContent(cellName));
  await userEvent.keyboard('{ControlOrMeta>}{End}{/ControlOrMeta}');
  await userEvent.keyboard(text);
}

/** Whether the cell's header says it was edited since its run, in its long words or its short one. */
function checkIsEditedSinceRun(cellName: string): boolean {
  return EDITED_SINCE_RUN.test(
    page.getByRole('article', {name: `Cell ${cellName}`}).element().textContent ?? ''
  );
}

function readExportsGroup(cellName: string): Element | null {
  return page
    .getByRole('article', {name: `Cell ${cellName}`})
    .element()
    .querySelector('[role="group"][aria-label="Exports"]');
}

function readExport(cellName: string, exportName: string): string | undefined {
  return readInspectedValue(readExportsGroup(cellName), exportName);
}

async function waitForExport(cellName: string, exportName: string, value: string): Promise<void> {
  await expect.poll(() => readExport(cellName, exportName), {timeout: LOAD_TIMEOUT_MS}).toBe(value);
}

/** Waits for the opening run's export of each tall cell, so the page is at its laid-out height. */
async function waitForTallRun(names: readonly string[]): Promise<void> {
  for (const name of names) {
    await waitForExport(name, name, '1');
  }
}

/**
 * What React Aria's live announcer, which `announce` speaks through, says from now until the test ends.
 * @sideEffect Watches the page for the announcer's new messages.
 */
function watchAnnouncements(): readonly string[] {
  const announced: string[] = [];
  const observer = new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        const element = node instanceof Element ? node : node.parentElement;
        if (element?.closest('[data-live-announcer]') !== null && node.textContent !== null) {
          announced.push(node.textContent);
        }
      }
    }
  });
  observer.observe(document.body, {childList: true, subtree: true, characterData: true});
  onTestFinished(() => observer.disconnect());
  return announced;
}

/** A page tall enough to scroll, restoring `scrollY` as a rebuild would. */
function RestoredPage({scrollY}: {scrollY: number}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [store] = useState(createEditorStore);
  useSavedInstall(
    {
      notebook: {
        title: '',
        summary: '',
        preview: undefined,
        frontMatter: {},
        references: '',
        cells: [],
        lock: {packages: {}, resolved: {}, kept: {}}
      },
      readNotebook: () => {
        throw new Error('The restored page reads no notebook.');
      },
      readRows: () => undefined,
      dispatch: store.dispatch,
      editors: createEditorRegistry(),
      authoring: () => {
        throw new Error('The restored page authors nothing.');
      },
      setSource: () => undefined,
      readSourcesView: () => undefined,
      noteCellsChange: () => undefined,
      onRenewed: () => undefined,
      listRef,
      mode: 'edit',
      changeMode: () => undefined
    },
    {scrollY, mode: 'edit'}
  );
  return <div ref={listRef} style={{height: '4000px'}} />;
}

async function nudgeAmount(steps: number): Promise<void> {
  (page.getByRole('slider', {name: 'Amount'}).element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowRight}'.repeat(steps));
}
