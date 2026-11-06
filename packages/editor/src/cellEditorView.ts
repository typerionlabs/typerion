/*
 * Everything that touches CodeMirror. `CellEditor` loads this module on demand, so a page hydrates its
 * buttons before the editor's code has arrived, and a server render never loads it.
 */

import {closeBrackets, closeBracketsKeymap} from '@codemirror/autocomplete';
import {defaultKeymap, history, historyKeymap, indentWithTab} from '@codemirror/commands';
import {javascript} from '@codemirror/lang-javascript';
import {python} from '@codemirror/lang-python';
import {bracketMatching, indentOnInput, indentUnit} from '@codemirror/language';
import {setDiagnostics} from '@codemirror/lint';
import type {Diagnostic} from '@codemirror/lint';
import {Compartment, EditorState} from '@codemirror/state';
import {drawSelection, EditorView, keymap, lineNumbers} from '@codemirror/view';

import type {CellProblem} from '#/cellProblems.ts';
import {editorTheme} from '#/editorTheme.ts';

/*
 * Types.
 */

/** A mounted editor, driven through plain calls rather than CodeMirror's types. */
export type CellEditorView = {
  readonly relabel: (label: string) => void;
  readonly showProblems: (problems: readonly CellProblem[]) => void;
  readonly focus: () => void;
  readonly destroy: () => void;
};

/** The languages a cell's editor reads, as the notebook format names them. */
export type CellEditorLanguage = 'ts' | 'py';

/*
 * Constants.
 */

const PYTHON_INDENT = '    ';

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
}): CellEditorView {
  const {parent, source, label, language, onSourceChange, onRun} = options;
  const labelCompartment = new Compartment();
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
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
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
            onSourceChange(update.state.doc.toString());
          }
        }),
        editorTheme
      ]
    })
  });
  return {
    relabel: nextLabel => view.dispatch({effects: labelCompartment.reconfigure(computeLabel(nextLabel))}),
    showProblems: problems =>
      view.dispatch(setDiagnostics(view.state, computeDiagnostics(problems, view.state.doc.length))),
    focus: () => view.focus(),
    destroy: () => view.destroy()
  };
}

/**
 * Each language's grammar, which colors its source through the editor's theme and indents its blocks.
 * Python's blocks indent by four spaces, as PEP 8 writes them.
 */
function computeGrammar(language: CellEditorLanguage) {
  return language === 'ts'
    ? javascript({typescript: true, jsx: true})
    : [python(), indentUnit.of(PYTHON_INDENT)];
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
