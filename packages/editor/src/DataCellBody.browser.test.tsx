import '#/index.css';
import {completionStatus, startCompletion} from '@codemirror/autocomplete';
import {EditorView} from '@codemirror/view';
import {getCM} from '@replit/codemirror-vim';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {DataCellBody} from '#/DataCellBody.tsx';
import type * as GridModule from '#/DataGrid.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createEditorRegistry} from '#/editorRegistry.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {pressRunAll} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {createEditorStore} from '#/state/store.ts';
import type {EditorHost} from '#/types/host.ts';
import {readInspectedValue} from '#/valueInspector.fixture.ts';
import {moveToNeighborCell} from '#/vimCells.ts';

// The hoisted load barrier must exist before static imports can request the real grid module.
const gridLoading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  return {gate: createDeferred<void>(), state: {requested: false}};
});

vi.mock('#/DataGrid.tsx', async original => {
  gridLoading.state.requested = true;
  await gridLoading.gate.promise;
  return original<typeof GridModule>();
});

const TIMEOUT_MS = 60_000;

/** How far past the opening notebook's own size the test host lets its text grow. */
const SIZE_ROOM_BYTES = 200;
const SIZE_REFUSAL = 'The notebook is too large to publish.';
const NOTEBOOK = `---
typerion: 1
title: Observations
summary: ''
custom: retained
---

\`\`\`csv {#observations key=name read=output .wide custom=kept}
name,count
milo,1
Vega,2
\`\`\`

\`\`\`ts {#total}
import {rows} from 'cell:observations';
export const total = rows.reduce((sum, row) => sum + row.count, 0);
\`\`\`
`;

test('a newer pending registry reveal wins over ordinary and Vim stand-in arrivals', async () => {
  onTestFinished(() => gridLoading.gate.resolve());
  const opened = readNotebookFile(NOTEBOOK).notebook!.cells[0]!;
  if (opened.language !== 'data') {
    throw new Error('The reveal fixture must open a data cell.');
  }
  const cells = ['focus-pending', 'vim-pending'].map(name => ({...opened, name}));
  const registry = createEditorRegistry();
  const renderCells = () => (
    <Provider store={createEditorStore()}>
      {cells.map(cell => (
        <DataCellBody
          key={cell.name}
          cell={cell}
          onChange={() => undefined}
          onActionsChange={() => undefined}
          links={{
            onSourceChange: () => undefined,
            onRun: () => undefined,
            languageService: undefined,
            onViewChange: view => registry.attach(cell.name, view)
          }}
        />
      ))}
    </Provider>
  );
  const screen = await render(renderCells());
  await expect.poll(() => gridLoading.state.requested).toBe(true);
  const ordinary = screen.getByLabelText('Data of cell focus-pending').element() as HTMLElement;
  const vim = screen.getByLabelText('Data of cell vim-pending');
  await expect.element(vim).toHaveAttribute('data-grid-stand-in', '');
  await userEvent.click(ordinary);
  const from = opened.source.lastIndexOf('2');
  expect(registry.reveal('focus-pending', {from, to: from + 1})).toBe('waiting');
  expect(moveToNeighborCell(ordinary, 'next', {unit: 'field', index: 0})).toBe(true);
  await expect.element(vim).toHaveFocus();
  expect(registry.reveal('vim-pending', {from, to: from + 1})).toBe('waiting');
  expect(registry.find('focus-pending')).toBeUndefined();
  expect(registry.find('vim-pending')).toBeUndefined();

  gridLoading.gate.resolve();

  for (const cell of cells) {
    const grid = screen.getByRole('grid', {name: `Data of cell ${cell.name}`});
    await expect.element(grid).toBeVisible();
    const target = grid.element().querySelector<HTMLElement>('[data-row="1"][data-column="1"]')!;
    await expect.element(target).toHaveAttribute('aria-selected', 'true');
    await expect.element(target).toHaveAttribute('tabindex', '0');
    const stale = grid.element().querySelector<HTMLElement>('[data-row="0"][data-column="0"]')!;
    await expect.element(stale).toHaveAttribute('aria-selected', 'false');
  }
  const lastGrid = screen.getByRole('grid', {name: 'Data of cell vim-pending'});
  await expect
    .element(lastGrid.element().querySelector<HTMLElement>('[data-row="1"][data-column="1"]')!)
    .toHaveFocus();
  await screen.rerender(renderCells());
  await expect
    .element(lastGrid.element().querySelector<HTMLElement>('[data-row="1"][data-column="1"]')!)
    .toHaveFocus();
});

test(
  'grid edits check, run, autosave, rename and remove through the real notebook snapshot',
  async () => {
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {data: NOTEBOOK}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="data" />
      </AppProvider>
    );
    const grid = screen.getByRole('grid', {name: 'Data of cell observations'});
    await expect.element(grid, {timeout: TIMEOUT_MS}).toBeVisible();
    const count = grid.element().querySelector<HTMLElement>('[data-row="0"][data-column="1"]')!;
    await userEvent.dblClick(count);
    await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '5');
    await userEvent.keyboard('{Enter}');
    await pressRunAll();
    await expect
      .poll(
        () =>
          readInspectedValue(
            screen
              .getByRole('region', {name: 'Output of cell total'})
              .getByRole('group', {name: 'Exports'})
              .element(),
            'total'
          ),
        {timeout: TIMEOUT_MS}
      )
      .toBe('7');

    const header = grid.element().querySelector<HTMLElement>('[data-row="-1"][data-column="0"]')!;
    await userEvent.dblClick(header);
    await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), 'person');
    await userEvent.keyboard('{Enter}');
    await expect
      .poll(
        async () => {
          const saved = await host.store.open('data');
          return readNotebookFile(saved!.text).notebook?.cells[0];
        },
        {timeout: TIMEOUT_MS}
      )
      .toMatchObject({
        language: 'data',
        key: 'person',
        source: 'person,count\nmilo,5\nVega,2',
        classes: ['wide'],
        read: ['output'],
        attributes: [['custom', 'kept']]
      });
    const saved = await host.store.open('data');
    expect(readNotebookFile(saved!.text).notebook?.frontMatter).toMatchObject({custom: 'retained'});

    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell observations'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Rename', exact: true}));
    const name = screen.getByRole('textbox', {name: 'Cell name'});
    await userEvent.fill(name, 'measurements');
    await userEvent.keyboard('{Enter}');
    await expect.element(screen.getByRole('grid', {name: 'Data of cell measurements'})).toBeVisible();
    await pressRunAll();
    await expect
      .poll(
        () =>
          readInspectedValue(
            screen
              .getByRole('region', {name: 'Output of cell total'})
              .getByRole('group', {name: 'Exports'})
              .element(),
            'total'
          ),
        {timeout: TIMEOUT_MS}
      )
      .toBe('7');
    await expect
      .poll(async () => (await host.store.open('data'))?.text, {timeout: TIMEOUT_MS})
      .toContain("from 'cell:measurements'");

    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell measurements'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Delete', exact: true}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Confirm delete'}));
    await expect
      .element(screen.getByRole('grid', {name: 'Data of cell measurements'}))
      .not.toBeInTheDocument();
    await expect
      .poll(
        async () => {
          const opening = await host.store.open('data');
          return readNotebookFile(opening!.text).notebook?.cells.map(cell => cell.name);
        },
        {timeout: TIMEOUT_MS}
      )
      .toEqual(['total']);
  },
  TIMEOUT_MS
);

test(
  'an import over the host’s size limit shows its refusal in the cell until the notebook fits again',
  async () => {
    gridLoading.gate.resolve();
    const opening = `---\ntyperion: 1\ntitle: Size limit\nsummary: ''\n---\n\n\`\`\`csv {#observations}\nname,count\nmilo,1\n\`\`\`\n`;
    const maxBytes = opening.length + SIZE_ROOM_BYTES;
    const base = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {limit: opening}
    });
    const host: EditorHost = {
      ...base,
      slots: {
        useSizeRefusal: () => text =>
          new TextEncoder().encode(text).byteLength > maxBytes ? SIZE_REFUSAL : undefined
      }
    };
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="limit" />
      </AppProvider>
    );
    const grid = screen.getByRole('grid', {name: 'Data of cell observations'});
    await expect.element(grid, {timeout: TIMEOUT_MS}).toBeVisible();
    const refusal = screen.getByRole('status').filter({hasText: SIZE_REFUSAL});
    const article = screen.getByRole('article', {name: 'Cell observations'}).element();
    const input = article.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File([`name,count\nVega,2`], 'small.csv', {type: 'text/csv'}));
    await userEvent.click(screen.getByRole('button', {name: 'Add its rows'}));
    await expect
      .poll(async () => (await host.store.open('limit'))?.text, {timeout: TIMEOUT_MS})
      .toContain('Vega,2');
    await expect.element(refusal).not.toBeInTheDocument();
    const rows = Array.from({length: SIZE_ROOM_BYTES}, (_, row) => `star${row},${row}`).join('\n');
    await userEvent.upload(input, new File([`name,count\n${rows}`], 'large.csv', {type: 'text/csv'}));
    await userEvent.click(screen.getByRole('button', {name: 'Add its rows'}));
    await expect.element(refusal, {timeout: TIMEOUT_MS}).toBeVisible();
    await userEvent.upload(input, new File([`name,count\nmilo,1`], 'fits.csv', {type: 'text/csv'}));
    await userEvent.click(screen.getByRole('button', {name: 'Replace the table'}));
    await expect.element(refusal, {timeout: TIMEOUT_MS}).not.toBeInTheDocument();
  },
  TIMEOUT_MS
);

test(
  'the size refusal shows in the largest Data cell alone, after a reload too, and follows the largest',
  async () => {
    gridLoading.gate.resolve();
    const rows = (count: number) => Array.from({length: count}, (_, row) => `star${row},${row}`).join('\n');
    const table = (name: string, body: string) => `\`\`\`csv {#${name}}\nname,count\n${body}\n\`\`\`\n`;
    const opening = `---\ntyperion: 1\ntitle: Size limit\nsummary: ''\n---\n\n${table('first', rows(10))}\n${table('largest', rows(40))}\n${table('tied', rows(40))}`;
    const maxBytes = opening.length - SIZE_ROOM_BYTES;
    const base = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {limit: opening}
    });
    const host: EditorHost = {
      ...base,
      slots: {
        useSizeRefusal: () => text =>
          new TextEncoder().encode(text).byteLength > maxBytes ? SIZE_REFUSAL : undefined
      }
    };
    const renderPage = () =>
      render(
        <AppProvider host={host} queryClient={new QueryClient()}>
          <DraftPage id="limit" />
        </AppProvider>
      );
    const readRefusingCells = () =>
      Array.from(document.querySelectorAll('article'))
        .filter(article =>
          Array.from(article.querySelectorAll('[role="status"]')).some(status =>
            status.textContent?.includes(SIZE_REFUSAL)
          )
        )
        .map(article => article.getAttribute('aria-label'));
    const importRows = async (cellName: string, text: string, action: string) => {
      const article = page.getByRole('article', {name: `Cell ${cellName}`});
      const input = article.element().querySelector<HTMLInputElement>('input[type="file"]')!;
      await userEvent.upload(input, new File([`name,count\n${text}`], 'rows.csv', {type: 'text/csv'}));
      await userEvent.click(article.getByRole('button', {name: action}));
    };

    const first = await renderPage();
    await expect
      .element(first.getByRole('grid', {name: 'Data of cell tied'}), {timeout: TIMEOUT_MS})
      .toBeVisible();
    await expect.poll(readRefusingCells).toEqual(['Cell largest']);
    await first.unmount();

    const reloaded = await renderPage();
    await expect
      .element(reloaded.getByRole('grid', {name: 'Data of cell tied'}), {timeout: TIMEOUT_MS})
      .toBeVisible();
    await expect.poll(readRefusingCells).toEqual(['Cell largest']);

    await importRows('first', rows(60), 'Add its rows');
    await expect.poll(readRefusingCells, {timeout: TIMEOUT_MS}).toEqual(['Cell first']);

    for (const cellName of ['first', 'largest', 'tied']) {
      await importRows(cellName, 'milo,1', 'Replace the table');
    }
    await expect
      .poll(async () => (await host.store.open('limit'))?.text, {timeout: TIMEOUT_MS})
      .not.toContain('star1,');
    await expect.poll(readRefusingCells, {timeout: TIMEOUT_MS}).toEqual([]);
  },
  TIMEOUT_MS
);

test(
  'connected append infers the merged table without rewriting authored checkbox words',
  async () => {
    const source = 'value\nyes';
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {
        append: `---\ntyperion: 1\ntitle: Append inference\nsummary: ''\n---\n\n\`\`\`csv {#observations .wide custom=kept}\n${source}\n\`\`\`\n`
      }
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="append" />
      </AppProvider>
    );
    const grid = screen.getByRole('grid', {name: 'Data of cell observations'});
    await expect.element(grid, {timeout: TIMEOUT_MS}).toBeVisible();
    const article = screen.getByRole('article', {name: 'Cell observations'}).element();
    const input = article.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File(['value\nalpha\nbeta'], 'text.csv', {type: 'text/csv'}));
    await userEvent.click(screen.getByRole('button', {name: 'Add its rows'}));
    await expect
      .poll(
        async () => {
          const saved = await host.store.open('append');
          return readNotebookFile(saved!.text).notebook?.cells[0];
        },
        {timeout: TIMEOUT_MS}
      )
      .toMatchObject({
        language: 'data',
        source: 'value\nyes\nalpha\nbeta',
        key: undefined,
        set: [],
        types: [],
        classes: ['wide'],
        attributes: [['custom', 'kept']]
      });
    const value = grid.element().querySelector<HTMLElement>('[data-row="0"][data-column="0"]')!;
    await userEvent.click(value);
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect
      .poll(
        async () => {
          const saved = await host.store.open('append');
          return readNotebookFile(saved!.text).notebook?.cells[0];
        },
        {timeout: TIMEOUT_MS}
      )
      .toMatchObject({
        language: 'data',
        source,
        key: undefined,
        set: [],
        types: [],
        classes: ['wide'],
        attributes: [['custom', 'kept']]
      });
  },
  TIMEOUT_MS
);

test(
  'Vim leaves F2 rename and Shift-F12 references to the real notebook language service',
  async () => {
    const previous = localStorage.getItem('typerion:key-bindings');
    localStorage.setItem('typerion:key-bindings', 'vim');
    onTestFinished(() => {
      if (previous === null) {
        localStorage.removeItem('typerion:key-bindings');
      } else {
        localStorage.setItem('typerion:key-bindings', previous);
      }
    });
    const notebook = `---\ntyperion: 1\ntitle: Vim language tools\nsummary: ''\n---\n\n\`\`\`ts {#source}\nexport const value = 1;\n\`\`\`\n\n\`\`\`ts {#reader}\nimport {value} from 'cell:source';\nexport const result = value + 1;\n\`\`\`\n`;
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {vim: notebook}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="vim" />
      </AppProvider>
    );
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: TIMEOUT_MS})
      .toBeVisible();
    await expect
      .poll(() => screen.container.querySelector('.cm-content[aria-label="Source of cell source"]'))
      .not.toBeNull();
    const content = screen.container.querySelector<HTMLElement>(
      '.cm-content[aria-label="Source of cell source"]'
    )!;
    const source = EditorView.findFromDOM(content)!;
    await expect.poll(() => getCM(source) !== null).toBe(true);
    source.focus();
    source.dispatch({selection: {anchor: source.state.doc.toString().indexOf('value')}});
    await userEvent.keyboard('{F2}');
    await userEvent.fill(screen.getByRole('textbox', {name: 'Rename value to'}), 'amount');
    await userEvent.keyboard('{Enter}');
    await expect
      .poll(() => source.state.doc.toString(), {timeout: TIMEOUT_MS})
      .toContain('export const amount = 1');
    source.dispatch({selection: {anchor: source.state.doc.toString().indexOf('amount')}});
    await userEvent.keyboard('{Shift>}{F12}{/Shift}');
    const reference = screen.getByRole('button', {name: /reader, line 2:.*amount/});
    await expect.element(reference, {timeout: TIMEOUT_MS}).toBeVisible();
    await userEvent.click(reference);
    const readerContent = screen.container.querySelector<HTMLElement>(
      '.cm-content[aria-label="Source of cell reader"]'
    )!;
    await expect.poll(() => document.activeElement).toBe(readerContent);
    const reader = EditorView.findFromDOM(readerContent)!;
    expect(reader.state.sliceDoc(reader.state.selection.main.from, reader.state.selection.main.to)).toBe(
      'amount'
    );
  },
  TIMEOUT_MS
);

test(
  'definitions of data column and key reads focus the grid and column rename is refused',
  async () => {
    const notebook = `---
typerion: 1
title: Two stars
summary: ''
---

\`\`\`csv {#measured key=name}
name,kelvin
Betelgeuse,3600
Rigel,12100
\`\`\`

\`\`\`ts {#hot}
import {byName} from 'cell:measured';
export const hot = byName.Rigel.kelvin;
\`\`\`
`;
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {stars: notebook}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="stars" />
      </AppProvider>
    );
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: TIMEOUT_MS})
      .toBeVisible();
    const grid = screen.getByRole('grid', {name: 'Data of cell measured'});
    await expect.element(grid, {timeout: TIMEOUT_MS}).toBeVisible();
    const content = screen.container.querySelector<HTMLElement>(
      '.cm-content[aria-label="Source of cell hot"]'
    );
    if (content === null) {
      throw new Error('The hot cell must have a mounted source editor.');
    }
    const editor = EditorView.findFromDOM(content);
    if (editor === null) {
      throw new Error('The hot cell must have a CodeMirror view.');
    }
    const source = editor.state.doc.toString();
    const header = grid.getByRole('columnheader', {name: /^kelvin/});
    const key = grid.getByRole('gridcell', {name: 'Rigel', exact: true});

    const clickWord = async (word: string): Promise<void> => {
      const line = [...content.querySelectorAll<HTMLElement>('.cm-line')].find(element =>
        element.textContent?.includes('byName.Rigel.kelvin')
      );
      if (line === undefined) {
        throw new Error('The hot cell must display the data column read.');
      }
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const index = node.textContent?.indexOf(word) ?? -1;
        if (index === -1) {
          continue;
        }
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        const box = range.getBoundingClientRect();
        const lineBox = line.getBoundingClientRect();
        await userEvent.click(line, {
          position: {x: box.left + box.width / 2 - lineBox.left, y: box.top + box.height / 2 - lineBox.top}
        });
        return;
      }
      throw new Error(`No ${word} in the hot cell.`);
    };

    await clickWord('kelvin');
    await userEvent.keyboard('{F12}');
    await expect.element(header, {timeout: TIMEOUT_MS}).toHaveFocus();
    await expect.element(header).toHaveAttribute('aria-selected', 'true');
    await expect.element(header).toHaveAttribute('tabindex', '0');

    await clickWord('Rigel');
    await userEvent.keyboard('{F12}');
    await expect.element(key, {timeout: TIMEOUT_MS}).toHaveFocus();
    await expect.element(key).toHaveAttribute('aria-selected', 'true');
    await expect.element(key).toHaveAttribute('tabindex', '0');

    await clickWord('kelvin');
    await userEvent.keyboard('{F2}');
    const field = screen.getByRole('textbox', {name: 'Rename kelvin to'});
    await expect.element(field).toBeVisible();
    await userEvent.fill(field, 'temperature');
    await userEvent.keyboard('{Enter}');
    await expect.element(field, {timeout: TIMEOUT_MS}).toHaveAttribute('aria-invalid', 'true');
    const description = field.element().getAttribute('aria-describedby');
    const refusal = description === null ? null : document.getElementById(description);
    if (refusal === null) {
      throw new Error('The refused rename must describe how to rename the data column.');
    }
    await expect.element(refusal).toBeVisible();
    await expect.element(field).toBeVisible();
    expect(editor.state.doc.toString()).toBe(source);
    await expect.element(header).toBeVisible();
  },
  TIMEOUT_MS
);

test(
  'a compiler data diagnostic reveals the actual typed CSV field',
  async () => {
    const notebook = NOTEBOOK.replace('key=name read=', 'key=name types=count:number read=');
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {diagnostic: notebook}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="diagnostic" />
      </AppProvider>
    );
    const grid = screen.getByRole('grid', {name: 'Data of cell observations'});
    await expect.element(grid, {timeout: TIMEOUT_MS}).toBeVisible();
    const field = grid.element().querySelector<HTMLElement>('[data-row="0"][data-column="1"]')!;
    await userEvent.dblClick(field);
    await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), 'oops');
    await userEvent.keyboard('{Enter}');
    const reveal = screen.getByRole('button', {name: /Reveal.*oops.*number/});
    await expect.element(reveal, {timeout: TIMEOUT_MS}).toBeVisible();
    await userEvent.click(reveal);
    await expect.poll(() => document.activeElement).toBe(field);
    await expect.element(field).toHaveAttribute('aria-invalid', 'true');
  },
  TIMEOUT_MS
);

test(
  'Escape dismisses real completion before signature help without leaving Vim insert mode',
  async () => {
    const previous = localStorage.getItem('typerion:key-bindings');
    localStorage.setItem('typerion:key-bindings', 'vim');
    onTestFinished(() => {
      if (previous === null) {
        localStorage.removeItem('typerion:key-bindings');
      } else {
        localStorage.setItem('typerion:key-bindings', previous);
      }
    });
    const notebook = `---\ntyperion: 1\ntitle: Vim language dismissal\nsummary: ''\n---\n\n\`\`\`ts {#source}\nexport const value = Math.max(1);\n\`\`\`\n`;
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {escape: notebook}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="escape" />
      </AppProvider>
    );
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: TIMEOUT_MS})
      .toBeVisible();
    await expect
      .poll(() => screen.container.querySelector('.cm-content[aria-label="Source of cell source"]'))
      .not.toBeNull();
    const content = screen.container.querySelector<HTMLElement>(
      '.cm-content[aria-label="Source of cell source"]'
    )!;
    const view = EditorView.findFromDOM(content)!;
    await expect.poll(() => getCM(view) !== null).toBe(true);
    view.focus();
    view.dispatch({selection: {anchor: view.state.doc.toString().indexOf(')')}});
    await userEvent.keyboard('i,');
    await expect
      .poll(() => screen.container.querySelector('.cm-typerion-signature'), {timeout: TIMEOUT_MS})
      .not.toBeNull();
    expect(getCM(view)?.state.vim?.insertMode).toBe(true);
    startCompletion(view);
    await expect.poll(() => completionStatus(view.state), {timeout: TIMEOUT_MS}).toBe('active');
    await userEvent.keyboard('{Escape}');
    expect(completionStatus(view.state)).toBeNull();
    expect(screen.container.querySelector('.cm-typerion-signature')).not.toBeNull();
    expect(getCM(view)?.state.vim?.insertMode).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.container.querySelector('.cm-typerion-signature')).toBeNull();
    expect(getCM(view)?.state.vim?.insertMode).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(getCM(view)?.state.vim?.insertMode).toBe(false);
  },
  TIMEOUT_MS
);
