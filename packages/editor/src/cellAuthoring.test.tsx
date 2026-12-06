import '#/index.css';
import {EditorView} from '@codemirror/view';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {parseCsv} from '@typerionlabs/format/data';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createCellAuthoring} from '#/cellAuthoring.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {pressRunAll} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {notebookLaidOut, selectRows} from '#/state/notebook.ts';
import {createEditorStore} from '#/state/store.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const NOTEBOOK_ID = 'authoring';

/** `config` shares a value that `use` reads, so a rename has an import to follow. */
const TEXT = `---
typerion: 1
title: 'Speeds'
summary: ''
---

\`\`\`ts {#config}
export const speed = 3;
\`\`\`

\`\`\`ts {#use}
import {speed} from 'cell:config';

export const doubled = speed * 2;
\`\`\`
`;

/** The checker's first answer waits for its worker and TypeScript's own declarations to load. */
const CHECKER_TIMEOUT_MS = 30_000;

const TEST_TIMEOUT_MS = 60_000;

/** A notebook with a table above where a cell is added, so a new query has one to read. */
const TABLE_TEXT = `---
typerion: 1
title: 'Moons'
summary: ''
---

\`\`\`csv {#planet-moons}
name,moons
mars,2
\`\`\`
`;

const STARTERS_TEXT = `---
typerion: 1
title: 'Starters'
summary: ''
---

<!-- cell intro -->
Planets and their moons.

\`\`\`ts {#bad}
export const bad: number = (() => {
  throw new Error('No reading came in.');
})();
\`\`\`

\`\`\`ts {#clean}
export const rows = [{name: 'Mars', moons: 2}];
\`\`\`

<!-- cell outro -->
More to come.
`;

const STARTER_KINDS = ['Text', 'Data', 'TypeScript', 'Python', 'R', 'SQL'] as const;

/** The first Python and R runs load their interpreters. */
const NATIVE_STARTER_TIMEOUT_MS = 180_000;

const ORIGINAL_SOURCE = 'export const original = 42;';

const LARGE_CELL_NAME = 'cell-9007199254740992';

const CELL_NAME_LIMIT = 64;

const FINAL_CELL_NAME = `cell-${'9'.repeat(CELL_NAME_LIMIT - 'cell-'.length)}`;

/*
 * Tests.
 */

test.each(['clean', 'bad', 'intro'] as const)(
  'every new cell kind opens without error after %s, and code runs, including blank SQL and R',
  async anchor => {
    const {host, screen} = await openPage(STARTERS_TEXT);
    await pressRunAll();
    await expect
      .poll(() => screen.getByRole('article', {name: 'Cell bad'}).element().textContent, {
        timeout: CHECKER_TIMEOUT_MS
      })
      .toContain('Error: No reading came in.');
    await expect
      .poll(() => screen.getByRole('article', {name: 'Cell clean'}).element().textContent, {
        timeout: CHECKER_TIMEOUT_MS
      })
      .toContain('Mars');

    for (const [index, kind] of STARTER_KINDS.entries()) {
      const name = `cell-${index + 1}`;
      screen
        .getByRole('button', {name: `Add a cell after ${anchor}`})
        .element()
        .focus();
      await userEvent.keyboard('{Enter}');
      await userEvent.click(screen.getByRole('menuitem', {name: kind, exact: true}));
      const cell = screen.getByRole('article', {name: `Cell ${name}`, exact: true});
      await expect.element(cell).toBeVisible();
      const saved = await waitForSave(host, notebook => notebook.cells.some(entry => entry.name === name));
      if (kind === 'R' || kind === 'SQL') {
        expect(saved.cells.find(entry => entry.name === name)?.source).toBe('');
      }
      await expect
        .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {
          timeout: CHECKER_TIMEOUT_MS
        })
        .toBeVisible();
      expect(cell.element().querySelector('.cm-lintRange-error')).toBeNull();

      if (kind === 'Text' || kind === 'Data') {
        continue;
      }
      const run = screen.getByRole('button', {name: `Run cell ${name}`, exact: true});
      await expect.element(run, {timeout: CHECKER_TIMEOUT_MS}).toBeEnabled();
      await userEvent.click(run);
      await expect
        .poll(() => cell.element().querySelector('header > [role="status"]')?.getAttribute('title'), {
          timeout: NATIVE_STARTER_TIMEOUT_MS
        })
        .toMatch(/Ran in \d+ ms/);
      expect(cell.element().textContent).not.toContain('Skipped because');
    }
  },
  NATIVE_STARTER_TIMEOUT_MS
);

test(
  'a cell added under the last imports what it shares, checks clean, takes the focus, and is saved',
  async () => {
    const {host, screen} = await openPage();

    await userEvent.click(screen.getByRole('button', {name: 'Add a TypeScript cell'}));

    const editor = await vi.waitFor(() => findEditor('cell-1'));
    expect(readSource('cell-1')).toBe("import {doubled} from 'cell:use';\n\n");
    await vi.waitFor(() => expect(document.activeElement).toBe(editor));
    await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
      timeout: CHECKER_TIMEOUT_MS
    });
    const saved = await waitForSave(host, notebook => notebook.cells.length === 3);
    expect(saved.cells.map(cell => [cell.name, cell.language])).toEqual([
      ['config', 'ts'],
      ['use', 'ts'],
      ['cell-1', 'ts']
    ]);
  },
  TEST_TIMEOUT_MS
);

test(
  'the + between two cells adds editable text there and gives its editor focus',
  async () => {
    const {host, screen} = await openPage();

    await userEvent.click(screen.getByRole('button', {name: 'Add a cell after config'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Text'}));

    const editor = await vi.waitFor(() => findEditor('cell-1'));
    await vi.waitFor(() => expect(document.activeElement).toBe(editor));
    await userEvent.keyboard('A paragraph.');
    const saved = await waitForSave(host, notebook => notebook.cells[1]?.source === 'A paragraph.');
    expect(saved.cells.map(cell => [cell.name, cell.language])).toEqual([
      ['config', 'ts'],
      ['cell-1', 'md'],
      ['use', 'ts']
    ]);
  },
  TEST_TIMEOUT_MS
);

test(
  "renaming a cell points every other cell's imports at its new name, and a taken name is refused",
  async () => {
    const {host, screen} = await openPage();
    await vi.waitFor(() => findEditor('use'));

    await userEvent.click(screen.getByRole('button', {name: 'config', exact: true}));
    const field = screen.getByRole('textbox', {name: 'Cell name'});
    await userEvent.fill(field, 'use');
    await expect
      .poll(() => screen.getByRole('alert').element().textContent)
      .toBe('Another cell is already named use.');
    await userEvent.fill(field, 'Settings');
    await userEvent.keyboard('{Enter}');

    await expect.element(screen.getByRole('article', {name: 'Cell settings'})).toBeVisible();
    await vi.waitFor(() =>
      expect(readSource('use')).toBe(
        "import {speed} from 'cell:settings';\n\nexport const doubled = speed * 2;"
      )
    );
    await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
      timeout: CHECKER_TIMEOUT_MS
    });
    const saved = await waitForSave(host, notebook => notebook.cells[0]?.name === 'settings');
    expect(saved.cells[1]?.source).toContain("from 'cell:settings'");
  },
  TEST_TIMEOUT_MS
);

test.each(['heading', 'reader'] as const)(
  'cell rename and all reader imports share one undo and redo from the %s',
  async origin => {
    const {host, screen} = await openPage();
    const reader = await vi.waitFor(() => findEditor('use'));
    await userEvent.click(screen.getByRole('button', {name: 'config', exact: true}));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), 'settings');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => readSource('use')).toContain("from 'cell:settings'");
    const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
    if (origin === 'heading') {
      screen.getByRole('button', {name: 'settings', exact: true}).element().focus();
    } else {
      reader.focus();
    }
    await userEvent.keyboard(`{${modifier}>}z{/${modifier}}`);
    await expect.element(screen.getByRole('article', {name: 'Cell config', exact: true})).toBeVisible();
    expect(readSource('use')).toContain("from 'cell:config'");
    await userEvent.keyboard(`{${modifier}>}{Shift>}z{/Shift}{/${modifier}}`);
    await expect.element(screen.getByRole('article', {name: 'Cell settings', exact: true})).toBeVisible();
    expect(readSource('use')).toContain("from 'cell:settings'");
    const saved = await waitForSave(host, notebook => notebook.cells[0]?.name === 'settings');
    expect(saved.cells[1]?.source).toContain("from 'cell:settings'");
  },
  TEST_TIMEOUT_MS
);

test(
  'a deferred text reader joins a cell rename on its undone branch',
  async () => {
    const {host, screen} = await openPage(`${TEXT}\n<!-- cell prose -->\nSpeed: \${cell.config.speed}.\n`);
    expect(document.querySelector('.cm-content[aria-label="Source of cell prose"]')).toBeNull();
    await userEvent.click(screen.getByRole('button', {name: 'config', exact: true}));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), 'settings');
    await userEvent.keyboard('{Enter}');
    const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
    screen.getByRole('button', {name: 'settings', exact: true}).element().focus();
    await userEvent.keyboard(`{${modifier}>}z{/${modifier}}`);
    await expect.element(screen.getByRole('article', {name: 'Cell config', exact: true})).toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell prose', exact: true}));
    const prose = await vi.waitFor(() => findEditor('prose'));
    expect(readSource('prose')).toBe('Speed: ${cell.config.speed}.');
    prose.focus();
    await userEvent.keyboard(`{${modifier}>}{Shift>}z{/Shift}{/${modifier}}`);
    await expect.element(screen.getByRole('article', {name: 'Cell settings', exact: true})).toBeVisible();
    expect(readSource('prose')).toBe('Speed: ${cell.settings.speed}.');
    const saved = await waitForSave(host, notebook => notebook.cells[0]?.name === 'settings');
    expect(saved.cells.at(-1)?.source).toBe('Speed: ${cell.settings.speed}.');
  },
  TEST_TIMEOUT_MS
);

test(
  'moves keep the menu button focused, and a confirmed delete focuses the remaining cell',
  async () => {
    const {host, screen} = await openPage();

    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell config'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Move down'}));
    await waitForSave(host, notebook => notebook.cells[0]?.name === 'use');
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', {name: 'Actions for cell config'}).element()
      )
    );
    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell config'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Move up'}));
    await waitForSave(host, notebook => notebook.cells[0]?.name === 'config');
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', {name: 'Actions for cell config'}).element()
      )
    );

    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell use'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Delete'}));
    await expect.element(screen.getByRole('menuitem', {name: 'Confirm delete'})).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell use'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Delete'}));
    expect(screen.getByRole('article', {name: 'Cell use'}).query()).not.toBeNull();
    await userEvent.click(screen.getByRole('menuitem', {name: 'Confirm delete'}));

    await expect.element(screen.getByRole('article', {name: 'Cell use'})).not.toBeInTheDocument();
    const saved = await waitForSave(host, notebook => notebook.cells.length === 1);
    await vi.waitFor(() => expect(document.activeElement).toBe(findEditor('config')));
    expect(saved.cells.map(cell => cell.name)).toEqual(['config']);
  },
  TEST_TIMEOUT_MS
);

test(
  'the title and description are edited in place and saved, and Escape puts back what a field held',
  async () => {
    const {host, screen} = await openPage();
    const title = screen.getByRole('textbox', {name: 'Title'});
    const description = screen.getByRole('textbox', {name: 'Description'});

    await userEvent.fill(title, 'Light speeds');
    await userEvent.click(description);
    await userEvent.keyboard('How fast things go.');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(title);
    await userEvent.keyboard(' and more {Escape}');

    await expect.element(title).toHaveValue('Light speeds');
    const saved = await waitForSave(host, notebook => notebook.summary === 'How fast things go.');
    expect(saved.title).toBe('Light speeds');
  },
  TEST_TIMEOUT_MS
);

test(
  'a new Data cell is focusable, editable and saved',
  async () => {
    const {host, screen} = await openPage();
    await userEvent.click(screen.getByRole('button', {name: 'Add a Data cell'}));
    const grid = screen.getByRole('grid', {name: 'Data of cell cell-1', exact: true});
    await expect.element(grid).toBeVisible();
    await vi.waitFor(() => expect(grid.element().contains(document.activeElement)).toBe(true));
    const initial = await waitForSave(host, notebook => notebook.cells.at(-1)?.language === 'data');
    const originalRows = readLastDataRows(initial);
    const row = originalRows.length - 1;
    await userEvent.click(screen.getByRole('button', {name: 'Add row', exact: true}));

    for (const [column, value] of ['edited', '2'].entries()) {
      const field = await vi.waitFor(() => {
        const found = grid
          .element()
          .querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`);
        if (found === null) {
          throw new Error(`The appended grid field ${row}:${column} is not rendered.`);
        }
        return found;
      });
      await userEvent.dblClick(field);
      await userEvent.fill(screen.getByRole('textbox', {name: 'Value', exact: true}), value);
      await userEvent.keyboard('{Enter}');
    }

    const saved = await waitForSave(host, notebook => {
      const last = readLastDataRows(notebook).at(-1);
      return last?.[0] === 'edited' && last[1] === '2';
    });
    expect(saved.cells.at(-1)?.language).toBe('data');
    expect(readLastDataRows(saved)).toEqual([...originalRows, ['edited', '2']]);
  },
  TEST_TIMEOUT_MS
);

test.each([
  ['Add an R cell', 'r', ''],
  ['Add a SQL cell', 'sql', '']
] as const)(
  '%s adds a cell that is focusable, editable and saved',
  async (buttonName, language, starter) => {
    const {host, screen} = await openPage();
    await userEvent.click(screen.getByRole('button', {name: buttonName}));
    const editor = await vi.waitFor(() => findEditor('cell-1'));
    await vi.waitFor(() => expect(document.activeElement).toBe(editor));
    expect(readSource('cell-1')).toBe(starter);
    const edit = 'edited';
    await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}{Enter}${edit}`);
    const saved = await waitForSave(host, notebook => notebook.cells.at(-1)?.source.includes(edit) === true);
    const savedCell = saved.cells.at(-1);
    expect(savedCell?.language).toBe(language);
  },
  TEST_TIMEOUT_MS
);

test.each([
  ['Add an R cell', TEXT, ''],
  ['Add a SQL cell', TEXT, ''],
  ['Add a SQL cell', TABLE_TEXT, 'select *\nfrom cell.planet_moons']
] as const)(
  '%s opens a cell as %j, and the notebook checks with no error',
  async (buttonName, text, starter) => {
    const {host, screen} = await openPage(text);
    await userEvent.click(screen.getByRole('button', {name: buttonName}));
    await vi.waitFor(() => expect(readSource('cell-1')).toBe(starter));
    await waitForSave(host, notebook => notebook.cells.at(-1)?.name === 'cell-1');

    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {
        timeout: CHECKER_TIMEOUT_MS
      })
      .toBeVisible();
  },
  TEST_TIMEOUT_MS
);

test(
  'a name issued by rename is not reused after its cell is deleted',
  async () => {
    const {host, screen} = await openPage();
    await userEvent.click(screen.getByRole('button', {name: 'config', exact: true}));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), 'cell-1');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell cell-1'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Delete', exact: true}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Confirm delete'}));
    await expect.element(screen.getByRole('article', {name: 'Cell cell-1'})).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', {name: 'Add a TypeScript cell'}));
    await vi.waitFor(() => findEditor('cell-2'));
    const saved = await waitForSave(host, notebook => notebook.cells.at(-1)?.name === 'cell-2');
    expect(saved.cells.map(cell => cell.name)).toEqual(['use', 'cell-2']);
    expect(saved.cells[0]?.source).toContain("from 'cell:cell-1'");
  },
  TEST_TIMEOUT_MS
);

test(
  'adding beyond the safe integer limit preserves the original source under a distinct name',
  async () => {
    const {host, screen} = await openPage(readSingleCellText(LARGE_CELL_NAME));
    await vi.waitFor(() => findEditor(LARGE_CELL_NAME));
    await userEvent.click(screen.getByRole('button', {name: 'Add a TypeScript cell'}));
    const nextName = 'cell-9007199254740993';
    await vi.waitFor(() => findEditor(nextName));
    const saved = await waitForSave(host, notebook => notebook.cells.length === 2);
    expect(saved.cells.map(cell => cell.name)).toEqual([LARGE_CELL_NAME, nextName]);
    expect(saved.cells[0]?.source).toBe(ORIGINAL_SOURCE);
    expect(saved.cells[1]?.source).toBe(`import {original} from 'cell:${LARGE_CELL_NAME}';\n\n`);
    expect(readSource(LARGE_CELL_NAME)).toBe(ORIGINAL_SOURCE);
  },
  TEST_TIMEOUT_MS
);

test(
  'exhaustion explains how to recover without creating or overwriting a cell',
  async () => {
    const {host, screen} = await openPage(readSingleCellText(FINAL_CELL_NAME));
    await vi.waitFor(() => findEditor(FINAL_CELL_NAME));
    const add = screen.getByRole('button', {name: 'Add a TypeScript cell'});
    await userEvent.click(add);
    await expect
      .element(screen.getByRole('alert'))
      .toHaveTextContent(
        'Automatic cell names are exhausted. Rename the highest-numbered cell, then reopen this notebook.'
      );
    expect(document.activeElement).toBe(add.element());
    expect(readSource(FINAL_CELL_NAME)).toBe(ORIGINAL_SOURCE);
    await userEvent.click(screen.getByRole('button', {name: FINAL_CELL_NAME, exact: true}));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), 'retired');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(add);
    await expect.element(screen.getByRole('alert')).toBeVisible();
    const saved = await waitForSave(host, notebook => notebook.cells[0]?.name === 'retired');
    expect(saved.cells.map(cell => [cell.name, cell.source])).toEqual([['retired', ORIGINAL_SOURCE]]);
  },
  TEST_TIMEOUT_MS
);

test('an exhausted add leaves sources, notebook state, focus and saves untouched', async () => {
  const notebook = readNotebookFile(readSingleCellText(FINAL_CELL_NAME)).notebook;
  if (notebook === undefined) {
    throw new Error('The counter-limit fixture must be a readable notebook.');
  }
  const store = createEditorStore();
  store.dispatch(notebookLaidOut({id: NOTEBOOK_ID, openingId: 'test-opening', notebook}));
  const writeSource = vi.fn();
  const noteCellsChange = vi.fn();
  const focusCell = vi.fn();
  const authoring = createCellAuthoring({
    notebookId: NOTEBOOK_ID,
    readState: () => store.getState(),
    dispatch: store.dispatch,
    readSource: () => undefined,
    writeSource,
    moveCellName: vi.fn(),
    editCell: vi.fn(),
    checkIsInError: () => false,
    noteCellsChange,
    finishRename: vi.fn(),
    noteNotebookChange: vi.fn(),
    focusCell
  });
  const before = store.getState();
  expect(await authoring.add(FINAL_CELL_NAME, 'ts')).toEqual(expect.any(String));
  expect(store.getState()).toBe(before);
  expect(writeSource).not.toHaveBeenCalled();
  expect(noteCellsChange).not.toHaveBeenCalled();
  expect(focusCell).not.toHaveBeenCalled();
  const row = selectRows(store.getState())[0];
  if (row === undefined) {
    throw new Error('The counter-limit fixture must contain its original cell.');
  }
  expect(await authoring.rename(row, 'retired', new AbortController().signal)).toBeUndefined();
  noteCellsChange.mockClear();
  const renamed = store.getState();
  expect(await authoring.add(row.id, 'ts')).toEqual(expect.any(String));
  expect(store.getState()).toBe(renamed);
  expect(writeSource).not.toHaveBeenCalled();
  expect(noteCellsChange).not.toHaveBeenCalled();
  expect(focusCell).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

/** @sideEffect Renders the notebook with its cells' runtime, and waits for its editors. */
async function openPage(text = TEXT) {
  const host = createMemoryHost({
    sandboxOrigin: `http://authoring.localhost:${SANDBOX_PORT}`,
    notebooks: {[NOTEBOOK_ID]: text}
  });
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <DraftPage id={NOTEBOOK_ID} />
    </AppProvider>
  );
  await expect.element(screen.getByRole('button', {name: 'Add a TypeScript cell'})).toBeEnabled();
  return {host, screen};
}

function findEditor(cellName: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`.cm-content[aria-label="Source of cell ${cellName}"]`);
  if (found === null) {
    throw new Error(`Cell ${cellName}’s editor hasn’t loaded.`);
  }
  return found;
}

function readSource(cellName: string): string {
  const view = EditorView.findFromDOM(findEditor(cellName));
  if (view === null) {
    throw new Error(`Cell ${cellName} has no mounted source editor.`);
  }
  return view.state.doc.toString();
}

/** The notebook as the store next holds it once `checkIsSaved` holds of it. */
async function waitForSave(
  host: EditorHost,
  checkIsSaved: (notebook: Notebook) => boolean
): Promise<Notebook> {
  return vi.waitFor(
    async () => {
      const opening = await host.store.open(NOTEBOOK_ID);
      const notebook = readNotebookFile(opening?.savedText ?? '').notebook;
      if (notebook === undefined || !checkIsSaved(notebook)) {
        throw new Error('The change isn’t saved yet.');
      }
      return notebook;
    },
    {timeout: SAVE_DELAY_MS * 4}
  );
}

function readLastDataRows(notebook: Notebook): readonly (readonly string[])[] {
  const cell = notebook.cells.at(-1);
  if (cell?.language !== 'data') {
    throw new Error('The saved notebook has no final Data cell.');
  }
  const parsed = parseCsv(cell.source);
  if (parsed.problem !== undefined) {
    throw new Error(JSON.stringify(parsed.problem));
  }
  return parsed.records.map(row => row.map(field => field.value));
}

function readSingleCellText(name: string): string {
  return `---\ntyperion: 1\ntitle: 'Counter'\nsummary: ''\n---\n\n\`\`\`ts {#${name}}\n${ORIGINAL_SOURCE}\n\`\`\`\n`;
}
