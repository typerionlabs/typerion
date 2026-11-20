import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {afterEach, expect, test} from 'vitest';

import {highlightStyle} from '#/editorTheme.ts';
import {proseMarks} from '#/proseMarks.ts';

/*
 * Constants.
 */

const views: EditorView[] = [];

/*
 * Tests.
 */

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
  }
});

test('a live value reads as TypeScript, in prose, in a formula and in a note', () => {
  const view = mount('So ${cell.x.y + 1} and $a = ${"b"}$.\n\n[^n]: Also ${cell.z}.\n');
  const values = [...view.contentDOM.querySelectorAll('.cm-prose-value')];
  expect(values.map(value => value.textContent)).toEqual(['${cell.x.y + 1}', '${"b"}', '${cell.z}']);
  const delimiters = [...view.contentDOM.querySelectorAll('.cm-prose-value-delimiter')];
  expect(delimiters.map(delimiter => delimiter.textContent)).toEqual(['${', '}', '${', '}', '${', '}']);
  // TypeScript's own tokens take the highlight style's classes, as a code cell's do.
  const tokenText = (selector: string) =>
    [...values[0]!.querySelectorAll(selector)].map(token => token.textContent);
  expect(tokenText('[class]:not(.cm-prose-value-delimiter)')).toContain('1');
});

test('citations and notes are set apart, a definition by its label alone', () => {
  const view = mount('As [@hyg, p. 2] shows[^n].\n\n[^n]: The note text.\n');
  const marked = (name: string) =>
    [...view.contentDOM.querySelectorAll(`.cm-prose-${name}`)].map(mark => mark.textContent);
  expect(marked('citation')).toEqual(['[@hyg, p. 2]']);
  expect(marked('note')).toEqual(['[^n]', '[^n]:']);
});

/*
 * Helpers.
 */

function mount(doc: string): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({doc, extensions: proseMarks(highlightStyle)})
  });
  views.push(view);
  return view;
}
