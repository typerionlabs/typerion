/*
 * Everything that touches CodeMirror. `CellEditor` loads this module on demand, so a page hydrates its
 * buttons before the editor's code has arrived, and a server render never loads it.
 */

import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
  completionStatus
} from '@codemirror/autocomplete';
import {history} from '@codemirror/commands';
import {css as cssLanguage} from '@codemirror/lang-css';
import {html} from '@codemirror/lang-html';
import {javascript} from '@codemirror/lang-javascript';
import {markdown} from '@codemirror/lang-markdown';
import {python} from '@codemirror/lang-python';
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
  syntaxHighlighting
} from '@codemirror/language';
import type {StreamParser, StringStream} from '@codemirror/language';
import {setDiagnostics} from '@codemirror/lint';
import type {Diagnostic} from '@codemirror/lint';
import {Compartment, EditorSelection, EditorState, Transaction} from '@codemirror/state';
import type {Extension} from '@codemirror/state';
import {drawSelection, EditorView, keymap, lineNumbers, placeholder, tooltips} from '@codemirror/view';
import type {ViewUpdate} from '@codemirror/view';
import {tags} from '@lezer/highlight';
import {getHotkeyManager} from '@tanstack/react-hotkeys';
import type {CellLanguage} from '@typerionlabs/format';

import {completeBibtex} from '#/bibtexCompletion.ts';
import {EDITOR_PROMPTS} from '#/cellEditorPrompt.ts';
import {CHECK_DELAY_MS} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {citationCompletionSource, noteCompletionSource} from '#/citationCompletion.ts';
import {createDiagnosticText} from '#/DiagnosticText.tsx';
import {EDITOR_KEYBOARD_HINT_ID} from '#/EditorKeyboardHint.tsx';
import {STANDARD_EDITOR_KEYMAP} from '#/editorKeymap.ts';
import {UNUSED_MARK_CLASS, editorTheme, highlightStyle} from '#/editorTheme.ts';
import {completeLatexCommand, formulaEditing} from '#/formulaEditing.ts';
import {cursorHover, goToDefinition, languageCompletionSources, languageHover} from '#/languageFeatures.ts';
import type {SymbolActions} from '#/languageFeatures.ts';
import {languageKeymap} from '#/languageKeymap.ts';
import {checkIsPageCovered} from '#/lib/appHotkeys.ts';
import {applyLinkedEdits, linkedHistory, prepareLinkedHistory} from '#/linkedHistory.ts';
import {scrollClearOfOverlays} from '#/overlayClearance.ts';
import {proseMarks} from '#/proseMarks.ts';
import {rLanguage} from '#/rLanguage.ts';
import {computeEditorKey, SHORTCUTS} from '#/shortcuts.ts';
import {QUIET_REVEAL_USER_EVENT, signatureHelp, SOURCE_INSTALL_USER_EVENT} from '#/signatureHelp.ts';
import {sqlCompletionSource} from '#/sqlCompletion.ts';
import {symbolReferences} from '#/symbolReferences.ts';
import {symbolRename} from '#/symbolRename.ts';
import type {Announce, CellLanguageService, CompletionSourceMode} from '#/types/language.ts';
import type {CellEditorLinks, CellSourceView, CitationSources} from '#/types/source.ts';
import {readEntryColumn, VIM_ENTER_EVENT} from '#/vimCells.ts';
import type {VimEntry} from '#/vimCells.ts';
import {css} from '#styled-system/css/index.js';
import {token} from '#styled-system/tokens/index.js';

/*
 * Types.
 */

/** A mounted editor, driven through plain calls rather than CodeMirror's types. */
export type CellEditorView = CellSourceView & {
  readonly relabel: (label: string) => void;
  /** Underlines `problems`, each offering its fixes in its tooltip when `applyFix` is given. */
  readonly showProblems: (problems: readonly CellProblem[], applyFix: CellEditorLinks['onApplyFix']) => void;
  /** Undefined keeps native editing read-only without replacing the document or history. */
  readonly setKeyBindings: (bindings: Extension | undefined) => void;
  /** Types `text` at the cursor, as the keys typed before the editor was there. */
  readonly type: (text: string) => void;
  readonly destroy: () => void;
};

/** BibTeX edits notebook sources, and HTML and CSS a view cell's shell. None is a cell language. */
export type CellEditorLanguage = CellLanguage | 'bibtex' | 'html' | 'css';

type CellDiagnostic = Diagnostic & Pick<CellProblem, 'isSyntaxError'>;

type BibtexPhase = 'outside' | 'opening' | 'key' | 'afterKey' | 'field' | 'value';

type BibtexState = {
  phase: BibtexPhase;
  valueDepth: number;
  isInQuotes: boolean;
};

/*
 * Constants.
 */

const PYTHON_INDENT = '    ';
const RUN_AND_ADVANCE_LANGUAGES: Readonly<Partial<Record<CellEditorLanguage, true>>> = {
  ts: true,
  py: true,
  r: true,
  sql: true
};
const SOURCE_MODES: Readonly<Partial<Record<CellEditorLanguage, CompletionSourceMode>>> = {
  ts: 'typescript',
  py: 'python',
  r: 'r',
  md: 'markdown'
};

/** Matches CodeMirror's escape hatch while language and Vim handlers consume Escape first. */
const TAB_ESCAPE_MS = 2_000;

const liveRegionClass = css({srOnly: true});

const bibtexParser: StreamParser<BibtexState> = {
  name: 'bibtex',
  startState: () => ({phase: 'outside', valueDepth: 0, isInQuotes: false}),
  copyState: state => ({...state}),
  token: readBibtexToken,
  languageData: {commentTokens: {}}
};

const bibtexLanguage = StreamLanguage.define(bibtexParser);

/** A text cell's diagram grammars, each loaded only once a fence's info string names it. */
const DIAGRAM_LANGUAGES: readonly LanguageDescription[] = [
  LanguageDescription.of({
    name: 'mermaid',
    load: async () => new LanguageSupport((await import('#/mermaidLanguage.ts')).mermaidLanguage)
  }),
  LanguageDescription.of({
    name: 'dot',
    load: async () => new LanguageSupport((await import('#/dotLanguage.ts')).dotLanguage)
  })
];

const proseHighlighting = syntaxHighlighting(
  HighlightStyle.define([
    {tag: tags.strong, fontWeight: token.var('fontWeights.current')},
    {tag: tags.emphasis, fontStyle: 'italic'},
    {tag: [tags.heading, tags.link, tags.url], color: token.var('colors.accent')},
    {tag: [tags.labelName, tags.propertyName], color: token.var('colors.syntax.type')}
  ])
);

/*
 * Helpers.
 */

/** @sideEffect Creates a CodeMirror editor inside `parent`. */
export function createCellEditorView(options: {
  readonly parent: HTMLElement;
  readonly source: string;
  readonly label: string;
  readonly language: CellEditorLanguage;
  readonly keyBindings: Extension | undefined;
  readonly onSourceChange: (source: string) => void;
  readonly onRun: () => void;
  readonly onRunAndAdvance?: () => void;
  readonly onTypingLineChange?: CellEditorLinks['onTypingLineChange'];
  /** Hover, completion and navigation for code or Markdown live expressions. */
  readonly languageService: CellLanguageService | undefined;
  /** The sources a text cell's citations complete from. */
  readonly citations?: CitationSources;
}): CellEditorView {
  const {parent, source, label, language, keyBindings, onSourceChange, onRun, languageService, citations} =
    options;
  const labelCompartment = new Compartment();
  const prompt = EDITOR_PROMPTS[language];
  const keyBindingsCompartment = new Compartment();
  const historyCompartment = new Compartment();
  let appliedKeyBindings = keyBindings;
  const cursorScroll: {frame: number | undefined} = {frame: undefined};
  const typing: {line: number | undefined; timer: ReturnType<typeof setTimeout> | undefined} = {
    line: undefined,
    timer: undefined
  };
  const diagnostics: {all: readonly CellDiagnostic[]; isQueued: boolean; isOpen: boolean} = {
    all: [],
    isQueued: false,
    isOpen: true
  };
  const refreshDiagnostics = () => {
    if (diagnostics.isQueued) {
      return;
    }
    diagnostics.isQueued = true;
    queueMicrotask(() => {
      diagnostics.isQueued = false;
      if (!diagnostics.isOpen) {
        return;
      }
      const shown =
        typing.line === undefined
          ? diagnostics.all
          : diagnostics.all.filter(
              problem =>
                problem.isSyntaxError !== true || view.state.doc.lineAt(problem.from).number !== typing.line
            );
      view.dispatch(setDiagnostics(view.state, shown));
    });
  };
  const settleTyping = () => {
    clearTimeout(typing.timer);
    typing.timer = undefined;
    if (typing.line !== undefined) {
      typing.line = undefined;
      options.onTypingLineChange?.(undefined);
      refreshDiagnostics();
    }
  };
  const updateTyping = (update: ViewUpdate) => {
    if (update.docChanged && diagnostics.all.length > 0) {
      diagnostics.all = diagnostics.all.map(problem => {
        const from = update.changes.mapPos(problem.from, 1);
        return {...problem, from, to: Math.max(from, update.changes.mapPos(problem.to, -1)), actions: []};
      });
      refreshDiagnostics();
    }
    if (language !== 'py') {
      return;
    }
    const line = update.state.doc.lineAt(update.state.selection.main.head).number;
    if (update.docChanged && update.view.hasFocus) {
      clearTimeout(typing.timer);
      typing.line = line;
      options.onTypingLineChange?.(line);
      typing.timer = setTimeout(settleTyping, CHECK_DELAY_MS);
      refreshDiagnostics();
      return;
    }
    if (update.selectionSet && line !== typing.line) {
      settleTyping();
    }
  };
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
    dispatchTransactions: (transactions, current) => {
      if (transactions.every(transaction => prepareLinkedHistory(transaction, announce))) {
        current.update(transactions);
      }
    },
    state: EditorState.create({
      doc: source,
      extensions: [
        language === 'md' ? [] : lineNumbers(),
        language === 'md' || language === 'bibtex' ? EditorView.lineWrapping : [],
        prompt === undefined ? [] : placeholder(prompt),
        historyCompartment.of(history()),
        linkedHistory(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        languageKeymap(completionKeymap),
        computeLanguageFeatures(languageService, announce, language, citations),
        keyBindingsCompartment.of(computeKeyBindings(keyBindings)),
        // Before the default keymap, so Mod-Enter runs the cell instead of inserting a blank line.
        keymap.of([
          {
            key: computeEditorKey(SHORTCUTS.run),
            run: () => {
              onRun();
              return true;
            }
          }
        ]),
        keymap.of([...closeBracketsKeymap, ...STANDARD_EDITOR_KEYMAP]),
        computeGrammar(language),
        labelCompartment.of(computeLabel(label)),
        // Editable content is focusable already. Saying so lets accessibility checks see that the
        // scrolling editor is reachable by keyboard.
        EditorView.contentAttributes.of({tabindex: '0', 'aria-describedby': EDITOR_KEYBOARD_HINT_ID}),
        EditorView.domEventObservers({
          keydown: (event, editorView) => {
            if (event.key === 'Escape' && !event.isComposing) {
              editorView.setTabFocusMode(TAB_ESCAPE_MS);
            }
          }
        }),
        // Code keeps its lines, so a long one scrolls sideways while it's typed. Once the author moves on
        // in the page, at any width, the cell shows each line's start again, which on a phone would
        // otherwise stay scrolled away. A switch to another window or app leaves the line where it was.
        EditorView.domEventHandlers({
          blur: (_event, editorView) => {
            settleTyping();
            editorView.setTabFocusMode(false);
            if (editorView.dom.ownerDocument.hasFocus()) {
              editorView.scrollDOM.scrollLeft = 0;
            }
          }
        }),
        EditorView.updateListener.of(update => {
          updateTyping(update);
          if (update.docChanged) {
            languageService?.cancel();
            onSourceChange(update.state.doc.toString());
          }
          if (update.view.hasFocus && update.transactions.some(transaction => transaction.scrollIntoView)) {
            if (cursorScroll.frame !== undefined) {
              cancelAnimationFrame(cursorScroll.frame);
            }
            cursorScroll.frame = requestAnimationFrame(() => {
              cursorScroll.frame = undefined;
              if (!view.hasFocus) {
                return;
              }
              const box = view.coordsAtPos(view.state.selection.main.head);
              if (box !== null) {
                scrollClearOfOverlays(view.dom.ownerDocument, box);
              }
            });
          }
        }),
        // The cell's body clips to its rounded corners, which would cut off a tooltip over the first
        // lines, and on iOS let the header take its presses. With the body as the parent, WebKit placed
        // tooltips thousands of pixels off. The cell itself clips nothing, and is near enough that a
        // tooltip scrolls with the editor.
        tooltips({parent: parent.closest('article') ?? undefined}),
        editorTheme
      ]
    })
  });
  // Resolve content padding before the gutter's first paint, rather than one animation frame later.
  view.lineBlockAtHeight(0);
  const enter = (event: Event) => {
    const entry = (event as CustomEvent<VimEntry>).detail;
    const {doc} = view.state;
    const line = entry.edge === 'first' ? doc.line(1) : doc.line(doc.lines);
    const head = line.from + Math.min(readEntryColumn(entry, 'character'), line.length);
    view.focus();
    view.dispatch({
      selection: EditorSelection.cursor(head),
      effects: EditorView.scrollIntoView(head, {y: 'nearest'})
    });
  };
  view.contentDOM.addEventListener(VIM_ENTER_EVENT, enter);
  // CodeMirror handles its content, but the empty gutter belongs to the same editing surface.
  const focusBelowSource = (event: MouseEvent) => {
    if (
      event.button !== 0 ||
      !view.state.facet(EditorView.editable) ||
      (event.target instanceof Node && view.contentDOM.contains(event.target))
    ) {
      return;
    }
    const end = view.state.doc.length;
    const lastLine = view.coordsAtPos(end);
    if (lastLine === null || event.clientY <= lastLine.bottom) {
      return;
    }
    event.preventDefault();
    view.dispatch({selection: EditorSelection.cursor(end), userEvent: 'select.pointer'});
    view.focus();
  };
  view.scrollDOM.addEventListener('click', focusBelowSource);
  const runAndAdvance =
    options.onRunAndAdvance === undefined || !RUN_AND_ADVANCE_LANGUAGES[language]
      ? undefined
      : getHotkeyManager().register(
          SHORTCUTS.advance.keys[0],
          event => {
            if (
              event.isComposing ||
              !view.state.facet(EditorView.editable) ||
              completionStatus(view.state) === 'active' ||
              checkIsPageCovered()
            ) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) {
              return;
            }
            options.onRunAndAdvance?.();
          },
          {
            target: view.contentDOM,
            capture: true,
            ignoreInputs: false,
            preventDefault: false,
            stopPropagation: false
          }
        );
  return {
    relabel: nextLabel => view.dispatch({effects: labelCompartment.reconfigure(computeLabel(nextLabel))}),
    setKeyBindings: bindings => {
      if (bindings === appliedKeyBindings) {
        return;
      }
      view.dispatch({effects: keyBindingsCompartment.reconfigure(computeKeyBindings(bindings))});
      appliedKeyBindings = bindings;
    },
    showProblems: (problems, applyFix) => {
      const next = computeDiagnostics(problems, view.state.doc.length, applyFix);
      diagnostics.all = next;
      refreshDiagnostics();
    },
    applyEdits: (edits, history) => {
      if (history !== undefined && history !== 'skip') {
        applyLinkedEdits(view, edits, history);
        return;
      }
      view.dispatch({
        changes: [...edits],
        annotations: Transaction.addToHistory.of(history !== 'skip'),
        userEvent: 'input.rename'
      });
    },
    reveal: (span, intent, announcement) => {
      const length = view.state.doc.length;
      const from = Math.min(span.from, length);
      const selection = {anchor: from, head: Math.min(span.to, length)};
      if (intent === 'select') {
        if (cursorScroll.frame !== undefined) {
          cancelAnimationFrame(cursorScroll.frame);
          cursorScroll.frame = undefined;
        }
        view.dispatch({selection, userEvent: QUIET_REVEAL_USER_EVENT});
        return;
      }
      // Focus first, so the page scrolls to the span rather than the editor's edge.
      view.focus();
      view.dispatch({
        selection,
        effects: EditorView.scrollIntoView(from, {y: 'center'})
      });
      if (intent === 'focus' && announcement !== undefined) {
        announce(announcement);
      }
    },
    focus: () => view.focus(),
    type: text =>
      view.dispatch(view.state.replaceSelection(text), {userEvent: 'input.type', scrollIntoView: true}),
    replaceSource: next => {
      const current = view.state.doc.toString();
      if (next === current) {
        return;
      }
      // Dropping the history and adding it back starts it afresh, so no step the person made maps
      // through the installed text, and undo can't bring back what it replaced.
      view.dispatch({
        changes: computeSourceChange(current, next),
        annotations: Transaction.addToHistory.of(false),
        userEvent: SOURCE_INSTALL_USER_EVENT,
        effects: historyCompartment.reconfigure([])
      });
      view.dispatch({effects: historyCompartment.reconfigure(history())});
      closeCompletion(view);
    },
    readSelection: () => {
      const {anchor, head} = view.state.selection.main;
      return {from: anchor, to: head};
    },
    destroy: () => {
      diagnostics.isOpen = false;
      runAndAdvance?.unregister();
      clearTimeout(typing.timer);
      languageService?.cancel();
      view.contentDOM.removeEventListener(VIM_ENTER_EVENT, enter);
      view.scrollDOM.removeEventListener('click', focusBelowSource);
      if (cursorScroll.frame !== undefined) {
        cancelAnimationFrame(cursorScroll.frame);
      }
      view.destroy();
      liveRegion.remove();
    }
  };
}

/**
 * The one change that turns `current` into `next`, spanning only what differs between them, so a caret
 * outside it stays where it was.
 */
function computeSourceChange(
  current: string,
  next: string
): {readonly from: number; readonly to: number; readonly insert: string} {
  const from = countSharedStart(current, next);
  const end = countSharedEnd(current.slice(from), next.slice(from));
  return {from, to: current.length - end, insert: next.slice(from, next.length - end)};
}

function countSharedStart(first: string, second: string): number {
  const limit = Math.min(first.length, second.length);
  for (let index = 0; index < limit; index += 1) {
    if (first[index] !== second[index]) {
      return index;
    }
  }
  return limit;
}

function countSharedEnd(first: string, second: string): number {
  const limit = Math.min(first.length, second.length);
  for (let index = 0; index < limit; index += 1) {
    if (first[first.length - 1 - index] !== second[second.length - 1 - index]) {
      return index;
    }
  }
  return limit;
}

function computeLanguageFeatures(
  service: CellLanguageService | undefined,
  announce: Announce,
  language: CellEditorLanguage,
  citations: CitationSources | undefined
): Extension {
  const citationSources =
    citations === undefined ? [] : [citationCompletionSource(citations), noteCompletionSource(citations)];
  const proseSources = language === 'md' ? [...citationSources, completeLatexCommand] : [];
  if (language === 'bibtex') {
    return autocompletion({defaultKeymap: false, override: [completeBibtex]});
  }
  if (service === undefined) {
    return proseSources.length === 0 ? [] : autocompletion({defaultKeymap: false, override: proseSources});
  }
  // A query's completions come from its tables' catalog, and its calls have no signatures to show.
  if (language === 'sql') {
    return [
      autocompletion({defaultKeymap: false, override: [sqlCompletionSource(service, highlightStyle)]}),
      languageHover(service, highlightStyle, announce, 'symbols'),
      cursorHover(service, highlightStyle, announce, 'symbols'),
      goToDefinition(service, announce),
      computeSymbolEditing('symbols', service, announce)
    ];
  }
  const sourceMode = SOURCE_MODES[language];
  if (sourceMode === undefined) {
    return [];
  }
  const actions = computeSymbolActions(language);
  return [
    autocompletion({
      defaultKeymap: false,
      override: [...proseSources, ...languageCompletionSources(service, highlightStyle, sourceMode, announce)]
    }),
    languageHover(service, highlightStyle, announce, actions),
    cursorHover(service, highlightStyle, announce, actions),
    signatureHelp(service, highlightStyle, announce),
    actions === 'docs-only' ? [] : goToDefinition(service, announce),
    computeSymbolEditing(actions, service, announce)
  ];
}

/**
 * F2 opens the rename field wherever names can be followed, so R's field says why its names stay as
 * they are rather than F2 doing nothing.
 */
function computeSymbolEditing(
  actions: SymbolActions,
  service: CellLanguageService,
  announce: Announce
): Extension {
  if (actions === 'symbols') {
    return [symbolRename(service, announce), symbolReferences(service, announce)];
  }
  return actions === 'definition' ? symbolRename(service, announce) : [];
}

/**
 * What a language's names offer beyond their docs. R has no checker to follow a name, so it goes to a
 * definition read from source but neither renames nor finds references.
 */
function computeSymbolActions(language: CellEditorLanguage): SymbolActions {
  if (language === 'ts' || language === 'md' || language === 'py') {
    return 'symbols';
  }
  return language === 'r' ? 'definition' : 'docs-only';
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
  if (language === 'r') {
    return rLanguage;
  }
  if (language === 'md') {
    return [
      markdown({codeLanguages: [...DIAGRAM_LANGUAGES]}),
      proseHighlighting,
      proseMarks(highlightStyle),
      formulaEditing()
    ];
  }
  if (language === 'bibtex') {
    return [bibtexLanguage, proseHighlighting];
  }
  if (language === 'html') {
    return html();
  }
  if (language === 'css') {
    return cssLanguage();
  }
  return [];
}

function computeLabel(label: string) {
  return EditorView.contentAttributes.of({'aria-label': label});
}

/**
 * Problems from a check of older text are clamped to the text as it stands. Each fix is a button in the
 * underline's tooltip, named by its whole title, as the problem list names it.
 */
function computeDiagnostics(
  problems: readonly CellProblem[],
  length: number,
  applyFix: CellEditorLinks['onApplyFix']
): CellDiagnostic[] {
  return problems.map(problem => {
    const from = Math.min(problem.from, length);
    const actions = (applyFix === undefined ? [] : (problem.fixes ?? [])).map(fix => ({
      name: fix.title,
      apply: () => applyFix?.(problem, fix)
    }));
    return {
      from,
      to: Math.min(Math.max(problem.to, from), length),
      // An unused import is faded, as editors show one, and never underlined as a problem.
      ...(problem.severity === 'unused'
        ? {severity: 'hint' as const, markClass: UNUSED_MARK_CLASS}
        : {severity: problem.severity}),
      message: problem.message,
      renderMessage: () => createDiagnosticText(problem.message),
      ...(problem.isSyntaxError === true ? {isSyntaxError: true as const} : {}),
      source: problem.code,
      actions
    };
  });
}

/** @sideEffect Advances the BibTeX stream and carries open values across lines. */
function readBibtexToken(stream: StringStream, state: BibtexState): string | null {
  if (state.valueDepth > 0) {
    readBibtexBracedValue(stream, state);
    return 'string';
  }
  if (state.isInQuotes) {
    readBibtexQuotedValue(stream, state);
    return 'string';
  }
  if (stream.eatSpace()) {
    return null;
  }
  return readBibtexPhase(stream, state);
}

function readBibtexPhase(stream: StringStream, state: BibtexState): string | null {
  switch (state.phase) {
    case 'outside':
      return readBibtexOutside(stream, state);
    case 'opening':
      return readBibtexOpening(stream, state);
    case 'key':
    case 'afterKey':
      return readBibtexKey(stream, state);
    case 'field':
      return readBibtexField(stream, state);
    case 'value':
      return readBibtexValue(stream, state);
  }
}

function readBibtexOpening(stream: StringStream, state: BibtexState): string {
  if (stream.eat(/[{(]/)) {
    state.phase = 'key';
    return 'bracket';
  }
  state.phase = 'outside';
  return readBibtexOutside(stream, state);
}

function readBibtexOutside(stream: StringStream, state: BibtexState): string {
  if (stream.match(/^@\s*[A-Za-z]+/)) {
    state.phase = 'opening';
    return 'keyword';
  }
  stream.next();
  stream.eatWhile(/[^@]/);
  return 'comment';
}

function readBibtexKey(stream: StringStream, state: BibtexState): string | null {
  if (stream.eat(',')) {
    state.phase = 'field';
    return 'punctuation';
  }
  if (stream.eat(/[})]/)) {
    state.phase = 'outside';
    return 'bracket';
  }
  if (state.phase === 'key' && stream.match(/^[^,\s})]+/)) {
    state.phase = 'afterKey';
    return 'labelName';
  }
  stream.next();
  return null;
}

function readBibtexField(stream: StringStream, state: BibtexState): string | null {
  if (stream.eat(/[})]/)) {
    state.phase = 'outside';
    return 'bracket';
  }
  if (stream.eat(',')) {
    return 'punctuation';
  }
  if (stream.match(/^[A-Za-z][\w-]*/)) {
    return 'propertyName';
  }
  if (stream.eat('=')) {
    state.phase = 'value';
    return 'operator';
  }
  stream.next();
  return null;
}

function readBibtexValue(stream: StringStream, state: BibtexState): string | null {
  if (stream.eat('{')) {
    state.valueDepth = 1;
    readBibtexBracedValue(stream, state);
    return 'string';
  }
  if (stream.eat('"')) {
    state.isInQuotes = true;
    readBibtexQuotedValue(stream, state);
    return 'string';
  }
  if (stream.match(/^\d+/)) {
    return 'number';
  }
  if (stream.eat('#')) {
    return 'operator';
  }
  if (stream.eat(',')) {
    state.phase = 'field';
    return 'punctuation';
  }
  if (stream.eat(/[})]/)) {
    state.phase = 'outside';
    return 'bracket';
  }
  if (stream.match(/^[A-Za-z][\w-]*/)) {
    return 'variableName';
  }
  stream.next();
  return null;
}

/** @sideEffect Reads a nested value through its closing brace or the line's end. */
function readBibtexBracedValue(stream: StringStream, state: BibtexState): void {
  while (!stream.eol()) {
    const char = stream.next();
    if (char === '\\') {
      stream.next();
    } else if (char === '{') {
      state.valueDepth += 1;
    } else if (char === '}') {
      state.valueDepth -= 1;
      if (state.valueDepth === 0) {
        return;
      }
    }
  }
}

/** @sideEffect Reads a quoted value through its unescaped closing quote or the line's end. */
function readBibtexQuotedValue(stream: StringStream, state: BibtexState): void {
  while (!stream.eol()) {
    const char = stream.next();
    if (char === '\\') {
      stream.next();
    } else if (char === '"') {
      state.isInQuotes = false;
      return;
    }
  }
}

function computeKeyBindings(bindings: Extension | undefined): Extension {
  const isReadOnly = bindings === undefined;
  return [
    bindings ?? [],
    EditorState.readOnly.of(isReadOnly),
    EditorView.editable.of(!isReadOnly),
    EditorView.contentAttributes.of({'aria-readonly': String(isReadOnly)})
  ];
}
