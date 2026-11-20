import {CompletionContext} from '@codemirror/autocomplete';
import {EditorSelection, EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {completeLatexCommand, formulaEditing} from '#/formulaEditing.ts';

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

describe('completeLatexCommand', () => {
  it('offers commands with what they give after a backslash, and nothing in plain prose', async () => {
    const typed = 'So $a \\prop';
    const result = await completeLatexCommand(contextAt(typed, typed.length));
    expect(result?.from).toBe(typed.indexOf('\\'));
    expect(result?.options).toContainEqual(
      expect.objectContaining({label: '\\propto', detail: '∝ proportional to'})
    );
    expect(await completeLatexCommand(contextAt('So prop', 7))).toBeNull();
  });
});

describe('formulaEditing', () => {
  it('colors a formula’s commands and marks, in prose and in notes, but not its live value', () => {
    const source = 'So $\\frac{a}{${cell.x.y}}$.\n\n[^n]: Where $b^2$.\n';
    const view = mount(source, 0);
    const colored = (name: string) =>
      [...view.contentDOM.querySelectorAll(`.cm-formula-${name}`)].map(mark => mark.textContent);
    expect(colored('command')).toEqual(['\\frac']);
    expect(colored('punctuation')).toEqual(['{', '}', '{', '}', '^']);
    expect(colored('delimiter')).toEqual(['$', '$', '$', '$']);
  });

  it('draws the formula under the cursor with its live value as text, or says why it won’t draw', async () => {
    const good = 'So $a = ${cell.x.y}$.';
    const drawn = mount(good, good.indexOf('a ='));
    await vi.waitFor(() => expect(readPreview(drawn)?.querySelector('.katex')).not.toBeNull());
    expect(readPreview(drawn)?.querySelector('.live-value')?.textContent).toContain('cell.x.y');

    const bad = 'So $a + \\nope$.';
    const refused = mount(bad, bad.indexOf('a +'));
    await vi.waitFor(() =>
      expect(readPreview(refused)?.textContent).toBe('Undefined control sequence: \\nope')
    );

    refused.dispatch({selection: EditorSelection.cursor(1)});
    expect(readPreview(refused)).toBeUndefined();
  });
});

/*
 * Helpers.
 */

function contextAt(doc: string, position: number): CompletionContext {
  return new CompletionContext(EditorState.create({doc}), position, true);
}

function mount(doc: string, cursor: number): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({doc, selection: EditorSelection.cursor(cursor), extensions: formulaEditing()})
  });
  views.push(view);
  return view;
}

function readPreview(view: EditorView): Element | undefined {
  return view.dom.querySelector('.cm-formula-preview') ?? undefined;
}
