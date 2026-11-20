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
  it('offers commands with what they give in a formula being typed, or in a closed one', async () => {
    const typed = 'So $a \\prop';
    const result = await completeLatexCommand(contextAt(typed, typed.length));
    expect(result?.from).toBe(typed.indexOf('\\'));
    expect(result?.options).toContainEqual(
      expect.objectContaining({label: '\\propto', detail: '∝ proportional to'})
    );
    const closed = 'So $$a \\prop b$$ here.';
    expect(await completeLatexCommand(contextAt(closed, closed.indexOf(' b$$')))).not.toBeNull();
    const bare = 'So $a \\';
    expect(await completeLatexCommand(contextAt(bare, bare.length))).not.toBeNull();
  });

  it('offers nothing in prose, a code span or a fence, where Enter must stay a new line', async () => {
    const sources = [
      'So \\prop and $b$.',
      'Run `$a \\prop` now.',
      'Code:\n\n```ts\nconst a = "$a \\prop";\n```\n'
    ];
    for (const source of sources) {
      const position = source.indexOf('prop') + 'prop'.length;
      expect(await completeLatexCommand(contextAt(source, position))).toBeNull();
    }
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

  it('says why the page won’t draw a formula too deep for KaTeX, or a note formula with a live value', async () => {
    const deep = `So $x = ${'{'.repeat(20_000)}x${'}'.repeat(20_000)}$.`;
    const nested = mount(deep, 5);
    await vi.waitFor(() =>
      expect(readPreview(nested)?.textContent).toBe('It is too large or too deeply nested.')
    );

    const note = 'See [^n].\n\n[^n]: Where $a = ${cell.x.y}$.\n';
    const inNote = mount(note, note.indexOf('a ='));
    expect(readPreview(inNote)?.textContent).toBe('A formula in a note can’t hold a live value.');
  });

  it('keeps one preview while the cursor moves within an unchanged formula, and makes a new one on an edit', async () => {
    const source = 'So $a + b + c$.';
    const view = mount(source, source.indexOf('a'));
    await vi.waitFor(() => expect(readPreview(view)?.querySelector('.katex')).not.toBeNull());
    const first = readPreview(view);

    view.dispatch({selection: EditorSelection.cursor(source.indexOf('c'))});
    expect(readPreview(view)).toBe(first);

    view.dispatch({changes: {from: source.indexOf('c'), insert: 'd + '}});
    expect(readPreview(view)).not.toBe(first);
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
