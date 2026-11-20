/*
 * Writing formulas in a text cell: their TeX colored, LaTeX commands completed after a `\`, and the
 * formula under the cursor drawn beside it as it's typed, or why it won't draw. Formulas are found by
 * the scanner that draws them, so the editor and the page agree where one starts. The command list and
 * KaTeX each load on first use.
 */

import {snippetCompletion} from '@codemirror/autocomplete';
import type {Completion, CompletionContext, CompletionResult} from '@codemirror/autocomplete';
import {StateField} from '@codemirror/state';
import type {EditorState, Extension} from '@codemirror/state';
import {Decoration, EditorView, showTooltip} from '@codemirror/view';
import type {DecorationSet, Tooltip} from '@codemirror/view';
import {listTextFormulas} from '@typerionlabs/format/cells';
import type {PlacedFormula, TextFormula} from '@typerionlabs/format/cells';

import stylesheet from 'katex/dist/katex.min.css?url';

/*
 * Constants.
 */

/** A command being typed: a backslash and the letters after it. */
const COMMAND_BEFORE = /\\[A-Za-z]*$/;

/** What a formula's TeX is made of, for coloring: commands, braces, and script and column marks. */
const TEX_TOKEN = /\\(?:[A-Za-z]+|.)|[{}]|[\^_&]/g;

/** TeX's special characters, which a live value's expression shows as text in a preview. */
const TEXT_SPECIAL = /[\\{}$&#^_%~]/g;
const TEXT_ESCAPES: Readonly<Record<string, string>> = {
  '\\': String.raw`\textbackslash{}`,
  '^': String.raw`\textasciicircum{}`,
  '~': String.raw`\textasciitilde{}`
};

const delimiterMark = Decoration.mark({class: 'cm-formula-delimiter'});
const commandMark = Decoration.mark({class: 'cm-formula-command'});
const punctuationMark = Decoration.mark({class: 'cm-formula-punctuation'});

/** The cell's formulas, found again on each edit. A text cell is short, so this stays cheap. */
const formulasField = StateField.define<readonly PlacedFormula[]>({
  create: state => listTextFormulas(state.doc.toString()),
  update: (formulas, transaction) =>
    transaction.docChanged ? listTextFormulas(transaction.state.doc.toString()) : formulas
});

const highlightField = StateField.define<DecorationSet>({
  create: state => computeHighlights(state.field(formulasField)),
  update: (highlights, transaction) =>
    transaction.docChanged ? computeHighlights(transaction.state.field(formulasField)) : highlights,
  provide: field => EditorView.decorations.from(field)
});

/** The TeX each preview drew, so a cursor moving within an unchanged formula keeps its preview. */
const previewTex = new WeakMap<Tooltip, string>();

/** The preview of the formula the cursor is in. */
const previewField = StateField.define<Tooltip | null>({
  create: state => computePreview(state, null),
  update: (preview, transaction) => computePreview(transaction.state, preview),
  provide: field => showTooltip.from(field)
});

/*
 * Helpers.
 */

/** A text cell's formula coloring and live preview. */
export function formulaEditing(): Extension {
  return [formulasField, highlightField, previewField];
}

/**
 * LaTeX commands after a `\`, anywhere in a text cell. A formula being typed has no closing `$` yet,
 * so the scanner can't see it, and a backslash before letters is rare in prose.
 * @sideEffect Loads the command list on first use.
 */
export async function completeLatexCommand(context: CompletionContext): Promise<CompletionResult | null> {
  const match = context.matchBefore(COMMAND_BEFORE);
  if (match === null) {
    return null;
  }
  return {from: match.from, options: await loadCompletions(), validFor: /^\\[A-Za-z]*$/};
}

function computeHighlights(formulas: readonly PlacedFormula[]): DecorationSet {
  const ranges = formulas.flatMap(({formula, offset}) => [
    delimiterMark.range(offset + formula.from, offset + formula.texFrom),
    ...listTexTokens(formula, offset).map(token =>
      (token.text.startsWith('\\') ? commandMark : punctuationMark).range(token.from, token.to)
    ),
    delimiterMark.range(offset + formula.texTo, offset + formula.to)
  ]);
  return Decoration.set(ranges, true);
}

/** The TeX tokens between a formula's live values, which keep prose's own coloring. */
function listTexTokens(
  formula: TextFormula,
  offset: number
): readonly {readonly text: string; readonly from: number; readonly to: number}[] {
  return formula.parts.flatMap((part, index) => {
    if (typeof part !== 'string') {
      return [];
    }
    const start = computePartStart(formula, index, offset);
    return [...part.matchAll(TEX_TOKEN)].map(match => ({
      text: match[0],
      from: start + match.index,
      to: start + match.index + match[0].length
    }));
  });
}

/** Where a part starts in the cell: where the part before it ends, past its text or its `${…}`. */
function computePartStart(formula: TextFormula, index: number, offset: number): number {
  const previous = formula.parts[index - 1];
  if (previous === undefined) {
    return offset + formula.texFrom;
  }
  if (typeof previous !== 'string') {
    return offset + previous.to;
  }
  return computePartStart(formula, index - 1, offset) + previous.length;
}

function computePreview(state: EditorState, previous: Tooltip | null): Tooltip | null {
  const selection = state.selection.main;
  if (!selection.empty) {
    return null;
  }
  const placed = state
    .field(formulasField)
    .find(
      ({formula, offset}) => selection.head >= offset + formula.from && selection.head <= offset + formula.to
    );
  if (placed === undefined) {
    return null;
  }
  const tex = computePreviewTex(placed.formula);
  if (previous !== null && previous.pos === selection.head && previewTex.get(previous) === tex) {
    return previous;
  }
  // At the cursor, which is always in view. A formula's end can be scrolled off a narrow editor.
  const tooltip: Tooltip = {
    pos: selection.head,
    above: false,
    create: () => createPreview(tex, placed.formula.mode)
  };
  previewTex.set(tooltip, tex);
  return tooltip;
}

/** The formula's TeX, each live value shown by its expression, set as text and marked as a value. */
function computePreviewTex(formula: TextFormula): string {
  return formula.parts
    .map(part => {
      if (typeof part === 'string') {
        return part;
      }
      const text = part.expression
        .trim()
        .replace(TEXT_SPECIAL, character => TEXT_ESCAPES[character] ?? `\\${character}`);
      return String.raw`\htmlClass{live-value}{\text{${text}}}`;
    })
    .join('');
}

/** @sideEffect Loads KaTeX and its styles on the first preview, and draws into the tooltip. */
function createPreview(tex: string, mode: 'inline' | 'display'): {readonly dom: HTMLElement} {
  const dom = document.createElement('div');
  dom.className = 'cm-formula-preview';
  linkMathStyles(dom.ownerDocument);
  void import('@typerionlabs/format/formulas').then(({checkMath, renderMath}) => {
    const problem = checkMath(tex, mode);
    if (problem === undefined) {
      dom.innerHTML = renderMath(tex, mode);
      return;
    }
    const message = document.createElement('p');
    message.className = 'cm-formula-problem';
    message.textContent = problem.message;
    dom.replaceChildren(message);
  });
  return {dom};
}

/** @sideEffect Links KaTeX's styles once, unless a drawn formula on the page already has. */
function linkMathStyles(page: Document): void {
  if (page.querySelector(`link[rel="stylesheet"][href="${stylesheet}"]`) !== null) {
    return;
  }
  const link = page.createElement('link');
  link.rel = 'stylesheet';
  link.href = stylesheet;
  page.head.append(link);
}

/** @sideEffect Loads the command list. */
async function loadCompletions(): Promise<readonly Completion[]> {
  const {LATEX_COMMANDS} = await import('#/latexCommands.ts');
  return LATEX_COMMANDS.map(command =>
    command.template === undefined
      ? {label: `\\${command.name}`, detail: command.detail, type: 'keyword'}
      : snippetCompletion(command.template, {
          label: `\\${command.name}`,
          detail: command.detail,
          type: 'function'
        })
  );
}
