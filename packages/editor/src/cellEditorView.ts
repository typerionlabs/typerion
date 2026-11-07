/*
 * Everything that touches CodeMirror. `CellEditor` loads this module on demand, so a page hydrates its
 * buttons before the editor's code has arrived, and a server render never loads it.
 */

import {autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap} from '@codemirror/autocomplete';
import {defaultKeymap, history, historyKeymap, indentWithTab} from '@codemirror/commands';
import {javascript} from '@codemirror/lang-javascript';
import {python} from '@codemirror/lang-python';
import {bracketMatching, indentOnInput, indentUnit} from '@codemirror/language';
import {setDiagnostics} from '@codemirror/lint';
import type {Diagnostic} from '@codemirror/lint';
import {Compartment, EditorState} from '@codemirror/state';
import type {Extension} from '@codemirror/state';
import {drawSelection, EditorView, keymap, lineNumbers, tooltips} from '@codemirror/view';
import type {CellEdit, CellSpan} from '@typerionlabs/compiler';
import type {CellLanguage} from '@typerionlabs/format';

import type {CellProblem} from '#/cellProblems.ts';
import {editorTheme, highlightStyle} from '#/editorTheme.ts';
import {cursorHover, goToDefinition, languageCompletionSources, languageHover} from '#/languageFeatures.ts';
import {signatureHelp} from '#/signatureHelp.ts';
import {symbolReferences} from '#/symbolReferences.ts';
import {symbolRename} from '#/symbolRename.ts';
import type {Announce, CellLanguageService} from '#/types/language.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** A mounted editor, driven through plain calls rather than CodeMirror's types. */
export type CellEditorView = {
  readonly relabel: (label: string) => void;
  readonly showProblems: (problems: readonly CellProblem[]) => void;
  /** Applies edits made outside the editor, such as a rename's, against its current text. */
  readonly applyEdits: (edits: readonly CellEdit[]) => void;
  /** Selects `span`, centers it, and focuses the editor, as for a definition another cell jumped to. */
  readonly reveal: (span: CellSpan) => void;
  readonly focus: () => void;
  readonly destroy: () => void;
};

/** The languages a cell's editor reads, as the notebook format names them. */
export type CellEditorLanguage = CellLanguage;

/*
 * Constants.
 */

const PYTHON_INDENT = '    ';

const liveRegionClass = css({srOnly: true});

/*
 * Helpers.
 */

/** @sideEffect Creates a CodeMirror editor inside `parent`. */
export function createCellEditorView(options: {
  readonly parent: HTMLElement;
  readonly source: string;
  readonly label: string;
  readonly language: CellEditorLanguage;
  readonly onSourceChange: (source: string) => void;
  readonly onRun: () => void;
  /** Hover, completion and the rest, for a TypeScript cell. */
  readonly languageService: CellLanguageService | undefined;
}): CellEditorView {
  const {parent, source, label, language, onSourceChange, onRun, languageService} = options;
  const labelCompartment = new Compartment();
  // Tooltips are made as they open, too late for a screen reader to notice them. This region is there
  // from the start, and they speak through it.
  const liveRegion = document.createElement('div');
  liveRegion.className = liveRegionClass;
  liveRegion.setAttribute('role', 'status');
  parent.append(liveRegion);
  const announce: Announce = text => {
    // Cleared first, so a message said twice is spoken twice.
    liveRegion.textContent = '';
    liveRegion.textContent = text;
  };
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: source,
      extensions: [
        lineNumbers(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        // Before the default keymap, so Mod-Enter runs the cell instead of inserting a blank line.
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              onRun();
              return true;
            }
          }
        ]),
        computeLanguageFeatures(languageService, announce),
        keymap.of([
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab
        ]),
        computeGrammar(language),
        labelCompartment.of(computeLabel(label)),
        // Editable content is focusable already. Saying so lets accessibility checks see that the
        // scrolling editor is reachable by keyboard.
        EditorView.contentAttributes.of({tabindex: '0'}),
        // Code keeps its lines, so a long one scrolls sideways while it's typed. Once the author moves on
        // in the page, at any width, the cell shows each line's start again, which on a phone would
        // otherwise stay scrolled away. A switch to another window or app leaves the line where it was.
        EditorView.domEventHandlers({
          blur: (_event, editorView) => {
            if (editorView.dom.ownerDocument.hasFocus()) {
              editorView.scrollDOM.scrollLeft = 0;
            }
          }
        }),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            languageService?.cancel();
            onSourceChange(update.state.doc.toString());
          }
        }),
        // The cell's body clips to its rounded corners, which would cut off a tooltip over the first
        // lines, and on iOS let the header take its presses. The cell itself clips nothing, and is near
        // enough that a tooltip scrolls with the editor.
        tooltips({parent: parent.closest('article') ?? undefined}),
        editorTheme
      ]
    })
  });
  return {
    relabel: nextLabel => view.dispatch({effects: labelCompartment.reconfigure(computeLabel(nextLabel))}),
    showProblems: problems =>
      view.dispatch(setDiagnostics(view.state, computeDiagnostics(problems, view.state.doc.length))),
    applyEdits: edits => view.dispatch({changes: [...edits], userEvent: 'input.rename'}),
    reveal: span => {
      const length = view.state.doc.length;
      const from = Math.min(span.from, length);
      // Focus first, so the page doesn't scroll to the editor's edge and then again to the span.
      view.focus();
      view.dispatch({
        selection: {anchor: from, head: Math.min(span.to, length)},
        effects: EditorView.scrollIntoView(from, {y: 'center'})
      });
    },
    focus: () => view.focus(),
    destroy: () => {
      view.destroy();
      liveRegion.remove();
    }
  };
}

/** The language service's features, in a TypeScript cell. Python's checker answers no questions yet. */
function computeLanguageFeatures(service: CellLanguageService | undefined, announce: Announce): Extension {
  if (service === undefined) {
    return [];
  }
  return [
    autocompletion({override: [...languageCompletionSources(service, highlightStyle)]}),
    languageHover(service, highlightStyle),
    cursorHover(service, highlightStyle, announce),
    signatureHelp(service, highlightStyle, announce),
    goToDefinition(service, announce),
    symbolRename(service, announce),
    symbolReferences(service, announce)
  ];
}

/**
 * Each language's grammar, which colors its source through the editor's theme and indents its blocks.
 * Python's blocks indent by four spaces, as PEP 8 writes them.
 */
function computeGrammar(language: CellEditorLanguage) {
  if (language === 'ts') {
    return javascript({typescript: true, jsx: true});
  }
  if (language === 'py') {
    return [python(), indentUnit.of(PYTHON_INDENT)];
  }
  return [];
}

function computeLabel(label: string) {
  return EditorView.contentAttributes.of({'aria-label': label});
}

/** Problems from a check of older text are clamped to the text as it stands. */
function computeDiagnostics(problems: readonly CellProblem[], length: number): Diagnostic[] {
  return problems.map(problem => {
    const from = Math.min(problem.from, length);
    return {
      from,
      to: Math.min(Math.max(problem.to, from), length),
      severity: problem.severity,
      message: problem.message,
      source: problem.code
    };
  });
}
