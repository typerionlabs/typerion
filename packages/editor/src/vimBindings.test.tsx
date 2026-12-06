import '#/index.css';
import {EditorView} from '@codemirror/view';
import {getCM} from '@replit/codemirror-vim';
import type {DataSettings} from '@typerionlabs/format/data';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {CellEditor} from '#/CellEditor.tsx';
import type * as EditorModule from '#/cellEditorView.ts';
import {DataGrid} from '#/DataGrid.tsx';
import {keyBindingsChanged} from '#/state/preferences.ts';
import {createEditorStore} from '#/state/store.ts';
import type * as BindingsModule from '#/vimBindings.ts';
import {loadEditorVim} from '#/vimLoad.ts';
import {readVimRegister, writeVimLines} from '#/vimRegister.ts';

const bindingsLoading = vi.hoisted(() => ({
  current: undefined as
    | {
        readonly release: Promise<void>;
        readonly editorRelease: Promise<void>;
        readonly onRequest: () => void;
      }
    | undefined
}));

vi.mock('#/vimBindings.ts', async original => {
  const held = bindingsLoading.current;
  if (held !== undefined) {
    held.onRequest();
    await held.release;
  }
  return original<typeof BindingsModule>();
});

vi.mock('#/cellEditorView.ts', async original => {
  await bindingsLoading.current?.editorRelease;
  return original<typeof EditorModule>();
});

vi.mock('#/vimLoad.ts', {spy: true});

const CSV = 'name,count\nmilo,10\nVega,20';
const SETTINGS: DataSettings = {key: 'name', set: [], types: []};

test('review.vim.bindings.cold: requested Vim cannot type a pending normal-mode key into source', async () => {
  const original = 'export const first = 1;\nexport const last = 2;';
  const source = {current: original};
  const requested = createDeferred<void>();
  const release = createDeferred<void>();
  const editorRelease = createDeferred<void>();
  bindingsLoading.current = {
    release: release.promise,
    editorRelease: editorRelease.promise,
    onRequest: requested.resolve
  };
  onTestFinished(() => {
    release.resolve();
    editorRelease.resolve();
    bindingsLoading.current = undefined;
  });
  const store = createEditorStore();
  store.dispatch(keyBindingsChanged('vim'));
  const screen = await render(
    <Provider store={store}>
      <CellEditor
        cell={{name: 'cold', language: 'ts', source: original}}
        readSource={() => source.current}
        problems={[]}
        checkedSource={undefined}
        links={{
          onSourceChange: next => {
            source.current = next;
          },
          onRun: () => undefined,
          languageService: undefined,
          onViewChange: () => undefined
        }}
      />
    </Provider>
  );
  await requested.promise;
  const surface = screen.getByLabelText('Source of cell cold');
  await expect.element(surface).toBeVisible();
  const host = screen.container.querySelector<HTMLElement>('[data-cell-editor]')!;
  await expect.element(host).toHaveAttribute('aria-busy', 'true');
  await expect.element(screen.getByRole('status')).not.toBeInTheDocument();
  await userEvent.click(surface);
  await userEvent.keyboard('i');
  expect(source.current).toBe(original);
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', 'pending paste');
  surface.element().dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles: true}));

  editorRelease.resolve();
  const content = screen.getByRole('textbox', {name: 'Source of cell cold'});
  await expect.element(content).toBeVisible();
  const editor = EditorView.findFromDOM(content.element() as HTMLElement);
  if (editor === null) {
    throw new Error('The released editor load must mount CodeMirror.');
  }
  expect(editor.state.doc.toString()).toBe(original);
  await expect.element(content).toHaveAttribute('contenteditable', 'false');
  await userEvent.keyboard('i');
  expect(editor.state.doc.toString()).toBe(original);
  release.resolve();
  await expect.poll(() => getCM(editor)).not.toBeNull();
  expect(editor.state.doc.toString()).toBe(original);
  editor.focus();
  await userEvent.keyboard('{Escape}');
  editor.dispatch({selection: {anchor: 0}});
  await userEvent.keyboard('dd');
  await expect.poll(() => source.current).toBe('export const last = 2;');
});

test('a failed Vim load explains recovery and keeps commands out of source', async () => {
  vi.mocked(loadEditorVim).mockRejectedValueOnce(new Error('The bindings chunk is unavailable.'));
  onTestFinished(() => vi.mocked(loadEditorVim).mockRestore());
  const store = createEditorStore();
  store.dispatch(keyBindingsChanged('vim'));
  const onSourceChange = vi.fn();
  const screen = await render(
    <Provider store={store}>
      <CellEditor
        cell={{name: 'failed', language: 'ts', source: 'const answer = 42;'}}
        readSource={() => 'const answer = 42;'}
        problems={[]}
        checkedSource={undefined}
        links={{
          onSourceChange,
          onRun: () => undefined,
          languageService: undefined,
          onViewChange: () => undefined
        }}
      />
    </Provider>
  );
  await expect
    .element(screen.getByRole('alert'))
    .toHaveTextContent(
      "Vim couldn't load its key bindings. Reload the page, or turn off Vim key bindings in Settings."
    );
  const content = screen.getByRole('textbox', {name: 'Source of cell failed', exact: true});
  await expect.element(content).toHaveAttribute('contenteditable', 'false');
  await userEvent.click(content);
  await userEvent.keyboard('i');
  expect(onSourceChange).not.toHaveBeenCalled();
});

test('Vim crosses real editors and virtual grid rows, shares its register, edits, undoes and switches off live', async () => {
  const store = createEditorStore();
  store.dispatch(keyBindingsChanged('vim'));
  const screen = await render(
    <Provider store={store}>
      <Notebook />
    </Provider>
  );
  await expect
    .poll(() =>
      screen.container.querySelector<HTMLElement>('.cm-content[aria-label="Source of cell before"]')
    )
    .not.toBeNull();
  const beforeContent = screen.container.querySelector<HTMLElement>(
    '.cm-content[aria-label="Source of cell before"]'
  )!;
  const beforeView = EditorView.findFromDOM(beforeContent)!;
  await expect.poll(() => getCM(beforeView) !== null).toBe(true);
  beforeView.focus();
  beforeView.dispatch({selection: {anchor: beforeView.state.doc.length}});
  await userEvent.keyboard('j');
  await expect.poll(() => position()).toEqual({row: '-1', column: '0'});
  await userEvent.keyboard('j');
  await userEvent.keyboard('yy');
  await userEvent.keyboard('j');
  await userEvent.keyboard('p');
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent('name,count\nmilo,10\nVega,20\nmilo,10', {normalizeWhitespace: false});
  await userEvent.keyboard('u');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(CSV);
  await userEvent.keyboard('{Control>}r{/Control}');
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent('name,count\nmilo,10\nVega,20\nmilo,10', {normalizeWhitespace: false});
  await userEvent.keyboard('G');
  await expect.poll(() => position()).toEqual({row: '2', column: '0'});
  await userEvent.keyboard('Vk');
  expect(screen.container.querySelectorAll('[role="gridcell"][aria-selected="true"]')).toHaveLength(4);
  await userEvent.keyboard('d');
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe('name,count\nmilo,10');
  await userEvent.keyboard('u');
  await userEvent.keyboard('G');
  await userEvent.keyboard('j');
  const afterContent = screen.container.querySelector<HTMLElement>(
    '.cm-content[aria-label="Source of cell after"]'
  )!;
  const afterView = EditorView.findFromDOM(afterContent)!;
  await expect.poll(() => document.activeElement).toBe(afterContent);
  await expect.poll(() => getCM(afterView) !== null).toBe(true);
  await userEvent.keyboard('k');
  await expect.poll(() => position()).toEqual({row: '2', column: '0'});
  await userEvent.keyboard('j');
  await userEvent.keyboard('p');
  expect(afterView.state.doc.toString()).toContain('Vega\t20\nmilo\t10');
  const mode = afterContent
    .closest('[data-cell-editor]')!
    .querySelector<HTMLElement>('[data-editor-vim-mode]')!;
  await expect.element(mode).toBeVisible();
  expect(mode.textContent).toContain('NORMAL');
  store.dispatch(keyBindingsChanged('standard'));
  await expect.poll(() => getCM(afterView)).toBeNull();
  const length = afterView.state.doc.length;
  await userEvent.keyboard('x');
  expect(afterView.state.doc.length).toBe(length + 1);
});

test('a wider real Vim register paste refuses atomically without losing source, settings, history or register bytes', async () => {
  const store = createEditorStore();
  store.dispatch(keyBindingsChanged('vim'));
  const screen = await render(
    <Provider store={store}>
      <Notebook />
    </Provider>
  );
  const grid = screen.getByRole('grid', {name: 'Data of cell observations'});
  const count = grid.element().querySelector<HTMLElement>('[data-row="0"][data-column="1"]')!;
  await userEvent.click(count);
  await userEvent.keyboard('i');
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '15');
  await userEvent.keyboard('{Escape}');
  const edited = 'name,count\nmilo,15\nVega,20';
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  writeVimLines('Sirius\t3\textra', 'yank');
  const register = readVimRegister();
  await userEvent.keyboard('p');
  await expect.element(screen.getByRole('alert')).toBeVisible();
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(SETTINGS);
  expect(readVimRegister()).toEqual(register);
  await userEvent.keyboard('u');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(CSV);
});

function Notebook() {
  const [before, setBefore] = useState('export const before = 1;');
  const [after, setAfter] = useState('export const after = 2;');
  const [data, setData] = useState({source: CSV, columns: SETTINGS});
  const [runs, setRuns] = useState(0);
  return (
    <main>
      <h1>Vim notebook</h1>
      <CellEditor
        cell={{name: 'before', language: 'ts', source: before}}
        readSource={() => before}
        problems={[]}
        checkedSource={undefined}
        links={{
          onSourceChange: setBefore,
          onRun: () => setRuns(current => current + 1),
          languageService: undefined,
          onViewChange: () => undefined
        }}
      />
      <DataGrid
        cellName="observations"
        {...data}
        onChange={(source, columns) => setData({source, columns})}
        onViewChange={() => undefined}
        onRun={() => setRuns(current => current + 1)}
        onActionsChange={() => undefined}
      />
      <CellEditor
        cell={{name: 'after', language: 'ts', source: after}}
        readSource={() => after}
        problems={[]}
        checkedSource={undefined}
        links={{
          onSourceChange: setAfter,
          onRun: () => setRuns(current => current + 1),
          languageService: undefined,
          onViewChange: () => undefined
        }}
      />
      <output aria-label="Stored CSV">{data.source}</output>
      <output aria-label="Stored schema">{JSON.stringify(data.columns)}</output>
      <output aria-label="Run requests">{runs}</output>
    </main>
  );
}

function position() {
  const focused = document.activeElement as HTMLElement | null;
  return {row: focused?.dataset.row, column: focused?.dataset.column};
}
