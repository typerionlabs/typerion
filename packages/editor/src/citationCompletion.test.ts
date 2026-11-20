import {completionStatus, startCompletion} from '@codemirror/autocomplete';
import {EditorView} from '@codemirror/view';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createCellEditorView} from '#/cellEditorView.ts';
import {appendEmptySource, computeNewSourceKey, listDefinedNoteIds} from '#/citationCompletion.ts';
import type {CitationSources} from '#/types/source.ts';

/*
 * Constants.
 */

/** A title that would read as markup or code if the menu rendered it as anything but text. */
const MARKED_TITLE = 'Stars <b>bright</b> and `faint`';

const ENTRY = '@misc{source1,\n  title = {},\n  url = {}\n}\n';

/*
 * Tests.
 */

test('a new source takes the first number no source holds yet', () => {
  expect(computeNewSourceKey(new Set())).toBe('source1');
  expect(computeNewSourceKey(new Set(['source1', 'source2']))).toBe('source3');
  expect(computeNewSourceKey(new Set(['source2', 'hyg']))).toBe('source1');
});

test('a new source is set off from the entry before it by one blank line', () => {
  expect(appendEmptySource('', 'source1')).toBe(ENTRY);
  expect(appendEmptySource('@misc{a}', 'source1')).toBe(`@misc{a}\n\n${ENTRY}`);
  expect(appendEmptySource('@misc{a}\n', 'source1')).toBe(`@misc{a}\n\n${ENTRY}`);
  expect(appendEmptySource('@misc{a}\n\n', 'source1')).toBe(`@misc{a}\n\n${ENTRY}`);
});

test('after [@ a text cell offers each source’s key with its title as plain text, and New source', async () => {
  const {view, parent} = mount('See [@', createSources());

  await openCompletion(view);

  const options = [...parent.ownerDocument.querySelectorAll('.cm-tooltip-autocomplete li')];
  expect(options.map(option => option.querySelector('.cm-completionLabel')?.textContent)).toEqual([
    'hyg',
    'New source…'
  ]);
  expect(options[0]?.querySelector('.cm-completionDetail')?.textContent).toBe(MARKED_TITLE);
  expect(options[1]?.querySelector('.cm-completionDetail')?.textContent).toBe('Adds an entry to the Sources');
});

test('a second source in one citation, after ; @, completes too', async () => {
  const {view} = mount('See [@hyg; @', createSources());

  await openCompletion(view);

  expect(completionStatus(view.state)).toBe('active');
});

test('New source adds an entry and cites its key, and the cell keeps the focus', async () => {
  const sources = createSources();
  const {view} = mount('See [@', sources);
  await openCompletion(view);

  await userEvent.click(page.getByRole('option', {name: /New source/}));

  expect(sources.add).toHaveBeenCalledTimes(1);
  expect(view.state.doc.toString()).toBe('See [@source1');
  expect(view.hasFocus).toBe(true);
});

test('after [^ a text cell offers the ids of the notes the notebook defines', async () => {
  const {view, parent} = mount('See [^', {...createSources(), listNoteIds: () => ['speed', 'mass']});

  await openCompletion(view);

  const labels = [...parent.ownerDocument.querySelectorAll('.cm-tooltip-autocomplete .cm-completionLabel')];
  expect(labels.map(label => label.textContent)).toEqual(['mass', 'speed']);
});

test('a note id lists each definition once, from text cells only', () => {
  const cells = [
    {language: 'md', source: 'A[^speed].\n\n[^speed]: Of light.\n'},
    {language: 'ts', source: 'const note = "[^code]: not prose";'},
    {language: 'md', source: '[^mass]: At rest.\n\n[^speed]: Again.\n'}
  ];
  expect(listDefinedNoteIds(cells)).toEqual(['speed', 'mass']);
});

test('text that isn’t a citation offers no source', async () => {
  const {view} = mount('See [link', createSources());

  startCompletion(view);
  await expect.poll(() => completionStatus(view.state)).not.toBe('pending');

  expect(completionStatus(view.state)).toBeNull();
});

/*
 * Helpers.
 */

function createSources(): CitationSources & {readonly add: ReturnType<typeof vi.fn<() => string>>} {
  return {
    list: () => [{key: 'hyg', title: MARKED_TITLE}],
    add: vi.fn(() => 'source1'),
    listNoteIds: () => []
  };
}

/** A text cell's editor holding `source`, its caret at the end. */
function mount(source: string, citations: CitationSources): {view: EditorView; parent: HTMLElement} {
  const parent = document.createElement('article');
  document.body.append(parent);
  const editor = createCellEditorView({
    parent,
    source,
    label: 'Source of cell intro',
    language: 'md',
    keyBindings: [],
    onSourceChange: () => undefined,
    onRun: () => undefined,
    languageService: undefined,
    citations
  });
  onTestFinished(() => {
    editor.destroy();
    parent.remove();
  });
  const view = EditorView.findFromDOM(parent.querySelector('.cm-editor')!)!;
  view.focus();
  view.dispatch({selection: {anchor: source.length}});
  return {view, parent};
}

async function openCompletion(view: EditorView): Promise<void> {
  startCompletion(view);
  await expect.poll(() => completionStatus(view.state)).toBe('active');
  await expect.poll(() => document.querySelector('.cm-tooltip-autocomplete li')).not.toBeNull();
}
