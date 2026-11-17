import {completionStatus, startCompletion} from '@codemirror/autocomplete';
import {EditorView} from '@codemirror/view';
import {expect, onTestFinished, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createCellEditorView} from '#/cellEditorView.ts';

/*
 * Tests.
 */

test('an entry type typed at a line start offers a template to fill in, named for what it is', async () => {
  const view = mount('@art');
  await openCompletion(view);

  await userEvent.click(page.getByRole('option', {name: /@article.*Journal paper/}));

  expect(view.state.doc.toString()).toBe(
    '@article{key,\n  author = {},\n  title = {},\n  journal = {},\n  year = {},\n  doi = {}\n}'
  );
});

test('inside an entry a line start offers the fields a reference list reads, each with its meaning', async () => {
  const view = mount('@misc{hyg,\n  ti');
  await openCompletion(view);

  await expect
    .element(page.getByRole('option', {name: /title.*the one field every entry needs/}))
    .toBeVisible();
  await userEvent.click(page.getByRole('option', {name: /^title/}));

  expect(view.state.doc.toString()).toBe('@misc{hyg,\n  title = {},');
});

test('a field’s value, and a line after a closed entry, offer nothing', async () => {
  for (const source of ['@misc{hyg,\n  title = {St', '@misc{hyg}\n  ti']) {
    const view = mount(source);
    startCompletion(view);
    await expect.poll(() => completionStatus(view.state)).not.toBe('pending');
    expect(completionStatus(view.state)).toBeNull();
  }
});

/*
 * Helpers.
 */

/** The Sources editor holding `source`, its caret at the end. */
function mount(source: string): EditorView {
  const parent = document.createElement('article');
  document.body.append(parent);
  const editor = createCellEditorView({
    parent,
    source,
    label: 'Sources',
    language: 'bibtex',
    keyBindings: [],
    onSourceChange: () => undefined,
    onRun: () => undefined,
    languageService: undefined
  });
  onTestFinished(() => {
    editor.destroy();
    parent.remove();
  });
  const view = EditorView.findFromDOM(parent.querySelector('.cm-editor')!)!;
  view.focus();
  view.dispatch({selection: {anchor: source.length}});
  return view;
}

async function openCompletion(view: EditorView): Promise<void> {
  startCompletion(view);
  await expect.poll(() => completionStatus(view.state)).toBe('active');
}
