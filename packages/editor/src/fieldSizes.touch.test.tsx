import '#/index.css';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import type {DataSettings} from '@typerionlabs/format/data';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {CellNameEditor} from '#/CellNameEditor.tsx';
import {DataGrid} from '#/DataGrid.tsx';
import {editorTheme} from '#/editorTheme.ts';
import {NotebookHero} from '#/NotebookHero.tsx';
import {createEditorStore} from '#/state/store.ts';
import {symbolRename} from '#/symbolRename.ts';
import type {CellLanguageService} from '#/types/language.ts';

/*
 * Constants.
 */

/** Below this, Safari on a phone zooms the page into a field it focuses. */
const FIELD_FONT_PX = 16;

/** Every field a person types into: not a box, a choice, a slider's track or a file picker. */
const TYPED_FIELDS =
  'input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="hidden"]), textarea, select, [contenteditable="true"]';

/** A source that draws a field of its own, by its tag, a `ui` field, or a CodeMirror editor. */
const DRAWS_FIELD =
  /<input|<textarea|<select|contentEditable|\b(Input|TextArea|DateInput|DateSegment|SearchField|NumberField|TextField|TextInput|ValueBox)\b|EditorView\(/;

/** The sources the tests below draw. A cell's editor is CodeMirror under `editorTheme`, as drawn here. */
const RENDERED = [
  'CellEditor.tsx',
  'cellEditorView.ts',
  'CellNameEditor.tsx',
  'DataGrid.tsx',
  'NotebookHero.tsx',
  'symbolRename.ts'
];

/** Sources whose only fields are `ui`'s own, unrestyled, which `ui`'s touch test sizes. */
const UI_FIELDS_ONLY = ['CellControls.tsx', 'DataTable.tsx'];

const DATA_SOURCE = 'name,count\nmilo,10';
const DATA_SETTINGS: DataSettings = {key: 'name', set: [], types: []};

/*
 * Tests.
 */

test("on a touch screen a cell's name field keeps its text at 16px", async () => {
  const screen = await render(<Name />);
  await userEvent.click(screen.getByRole('button', {name: 'config', exact: true}));
  await expect.element(screen.getByRole('textbox', {name: 'Cell name'})).toBeVisible();

  expect(readSmallFields()).toEqual([]);
});

test("on a touch screen a notebook's title and its description keep their text at 16px", async () => {
  const screen = await render(<Hero />);
  await expect.element(screen.getByRole('textbox', {name: 'Description', exact: true})).toBeVisible();

  expect(readSmallFields()).toEqual([]);
});

test("on a touch screen a cell's code and its rename field keep their text at 16px", async () => {
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: 'speed',
      selection: {anchor: 2},
      extensions: [
        editorTheme,
        symbolRename({rename: vi.fn()} as unknown as CellLanguageService, () => undefined)
      ]
    })
  });
  onTestFinished(() => {
    view.destroy();
    parent.remove();
  });
  view.focus();
  await userEvent.keyboard('{F2}');
  await vi.waitFor(() => expect(parent.querySelector('input')).not.toBeNull());

  expect(readSmallFields()).toEqual([]);
});

test("on a touch screen a data grid's value field keeps its text at 16px", async () => {
  const screen = await render(<Grid />);
  const count = screen.container.querySelector<HTMLElement>('[data-row="0"][data-column="1"]');
  if (count === null) {
    throw new Error('The grid drew no count field.');
  }
  await userEvent.dblClick(count);
  await expect.element(screen.getByRole('textbox', {name: 'Value'})).toBeVisible();

  expect(readSmallFields()).toEqual([]);
});

test('every source that draws a field is drawn above, or draws only ui fields', () => {
  const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.{test,stories,fixture}.{ts,tsx}'], {
    query: '?raw',
    import: 'default',
    eager: true
  });
  const unchecked = Object.entries(sources)
    .filter(([, source]) => DRAWS_FIELD.test(source))
    .map(([path]) => path.replace(/^\.\//, ''))
    .filter(path => !RENDERED.includes(path) && !UI_FIELDS_ONLY.includes(path))
    .map(path => `${path}: draw it in a touch test above and add it to RENDERED, or to UI_FIELDS_ONLY if so`);

  expect(unchecked).toEqual([]);
});

/*
 * Helpers.
 */

/** Each drawn field under 16px, as its name and size. */
function readSmallFields(): readonly string[] {
  expect(matchMedia('(pointer: coarse)').matches).toBe(true);
  return [...document.querySelectorAll<HTMLElement>(TYPED_FIELDS)]
    .filter(field => field.getClientRects().length > 0)
    .filter(field => Number.parseFloat(getComputedStyle(field).fontSize) < FIELD_FONT_PX)
    .map(field => `${field.getAttribute('aria-label') ?? field.tagName} ${getComputedStyle(field).fontSize}`);
}

function Name() {
  const [isEditing, setIsEditing] = useState(false);
  return (
    <CellNameEditor
      name="config"
      isEditing={isEditing}
      onEditingChange={editing => setIsEditing(editing === 'open')}
      validate={() => undefined}
      onRename={() => undefined}
    />
  );
}

function Hero() {
  const [title, setTitle] = useState('Orbits');
  const [summary, setSummary] = useState('Where each moon goes');
  return (
    <NotebookHero title={title} summary={summary} onTitleChange={setTitle} onSummaryChange={setSummary} />
  );
}

function Grid() {
  const [store] = useState(createEditorStore);
  const [snapshot, setSnapshot] = useState({source: DATA_SOURCE, columns: DATA_SETTINGS});
  return (
    <Provider store={store}>
      <DataGrid
        cellName="observations"
        {...snapshot}
        onChange={(source, columns) => setSnapshot({source, columns})}
        onViewChange={() => undefined}
        onRun={() => undefined}
        onActionsChange={() => undefined}
      />
    </Provider>
  );
}
