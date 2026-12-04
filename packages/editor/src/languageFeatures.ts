/*
 * Hover, completion and go to definition from the checker's language service, which answers in its own
 * worker.
 */

import {closeCompletion, pickedCompletion, startCompletion} from '@codemirror/autocomplete';
import type {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource
} from '@codemirror/autocomplete';
import {StateEffect} from '@codemirror/state';
import type {EditorState, Extension} from '@codemirror/state';
import {closeHoverTooltips, EditorView, hoverTooltip, ViewPlugin} from '@codemirror/view';
import type {Tooltip, TooltipView} from '@codemirror/view';
import type {Highlighter} from '@lezer/highlight';
import type {CellCompletion, CellEdit, ResolvedCompletion} from '@typerionlabs/compiler';
import {listTextExpressionSpans} from '@typerionlabs/format/cells';
import {readMediaQuery} from '@typerionlabs/ui';
import {createElement} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';

import {DefinitionHoverActions} from '#/DefinitionHoverActions.tsx';
import {
  dismissDocsOnEscape,
  readPlainText,
  renderCompletionDocs,
  renderLanguageDocs
} from '#/languageDocs.ts';
import {languageKeymap} from '#/languageKeymap.ts';
import {computeEditorKey, SHORTCUTS, UNNAMED_EDITOR_KEYS} from '#/shortcuts.ts';
import {SymbolHoverActions} from '#/SymbolHoverActions.tsx';
import {openReferencesAt} from '#/symbolReferences.ts';
import {openRenameAt} from '#/symbolRename.ts';
import {defineTooltipField} from '#/tooltipField.ts';
import type {
  Announce,
  CellLanguageService,
  PackageHover,
  CompletionSourceMode,
  ImportableSpecifier
} from '#/types/language.ts';

/*
 * Types.
 */

/**
 * What a name offers in its documentation hover: all its
 * actions, going to its definition, or its docs alone.
 */
export type SymbolActions = 'symbols' | 'definition' | 'docs-only';

type Resolve = (completion: CellCompletion, source: string) => Promise<ResolvedCompletion | undefined>;

/*
 * Constants.
 */

/** The class on drawn docs, which the editor's theme styles. */
const LANGUAGE_DOCS_CLASS = 'cm-typerion-docs';

/**
 * How long the pointer rests before a hover shows. Under about 150 ms a passing pointer opens tooltips,
 * and over about 250 ms a deliberate hover feels broken.
 */
const HOVER_DELAY_MS = 200;

/** After a hover closes, a hover within this window opens at once: long enough to reach the next symbol. */
const HOVER_WARM_MS = 300;

/**
 * When a hover last closed, shared by every editor on the page, so moving from a symbol in one cell to a
 * symbol in the next feels like one gesture.
 */
const hoverWarmth = {closedAt: Number.NEGATIVE_INFINITY};

/** Sets or clears the hover shown at the cursor. */
const setCursorHover = StateEffect.define<PackageHover | undefined>();

const viewLifetime = ViewPlugin.define(() => ({
  isActive: true,
  destroy() {
    this.isActive = false;
  }
}));

/** On touch screens there is no pointer to hover with, so selecting a word shows its hover instead. */
const COARSE_POINTER_QUERY = '(pointer: coarse)';

/** Touch leaves `:hover` behind, so only a hovering pointer may ask for pointer documentation. */
const HOVER_POINTER_QUERY = '(hover: hover)';

/** Identifier characters: typing more of them narrows the current list instead of asking again. */
const IDENTIFIER_PATTERN = /^[\w$]*$/;
const PYTHON_IDENTIFIER_PATTERN = /^[\p{ID_Continue}]*$/u;
const PYTHON_WORD_BEFORE_CURSOR = /[\p{ID_Continue}]+$/u;

/** A completion that writes a whole import statement, as the language service offers after `import {`. */
const IMPORT_STATEMENT_START = /^\s*import\b/;

/** What can follow a completed import statement on its line: the `}` the editor closed when `{` was typed. */
const CLOSED_BRACE_AFTER = /^[ \t]*\}[ \t]*$/;

const WORD_BEFORE_CURSOR = /[\w$]+$/;

/** A bare npm specifier, optionally scoped, with an optional subpath: not a relative or absolute path. */
const PACKAGE_SPECIFIER_PATTERN = /^(?:@[\w.-]+\/)?\w[\w.-]*(?:\/[\w.-]+)*$/;

/** The text of an import specifier being typed, from its opening quote. */
const IMPORT_SPECIFIER_PATTERN = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([\w:@/.-]*)$/;

/** The characters after which the language service has member or path suggestions. */
const TRIGGER_CHARACTERS: ReadonlySet<string> = new Set(['.', '"', "'", '`', '/', '@', '<', '#']);

/** The kind icons CodeMirror draws, by LSP `CompletionItemKind`. */
const COMPLETION_TYPES: Readonly<Record<number, string>> = {
  1: 'text',
  2: 'method',
  3: 'function',
  4: 'function',
  5: 'property',
  6: 'variable',
  7: 'class',
  8: 'interface',
  9: 'namespace',
  10: 'property',
  13: 'enum',
  14: 'keyword',
  20: 'enum',
  21: 'constant',
  22: 'class',
  25: 'type'
};

/** CodeMirror ranks by match quality, then by `boost`, which it caps at 99 each way. */
const MAX_BOOST = 99;

/** The gap in boost between the language service's ranks: locals, then members, then globals, and so on. */
const BOOST_STEP = 10;

/**
 * How long typing pauses before the host is asked for notebooks to import, so a quick run of keys asks
 * once rather than once a key. Only that question waits: the cells above show at once.
 */
const NODE_QUERY_PAUSE_MS = 150;

/** The most notebooks a list shows from the host, so a host that sends its whole catalogue can't flood it. */
const MAX_HOST_SUGGESTIONS = 50;

/** An import specifier's list in the PoC's order: the cells above, then notebooks, then built-ins. */
const CELL_SPECIFIER_BOOST = 2;
const NODE_SPECIFIER_BOOST = 1;
const BUILT_IN_SPECIFIER_BOOST = 0;

/** The characters a specifier's list keeps narrowing on, without asking again. */
const SPECIFIER_VALID_FOR = /^[\w:@/-]*$/;

const NO_SPECIFIERS: readonly ImportableSpecifier[] = [];

/*
 * Helpers.
 */

/**
 * Shows the type and docs of the code under the pointer. The pointer must rest for a moment first, so
 * sweeping across code doesn't flash tooltips. Once one has shown, the next symbol's opens at once.
 */
export function languageHover(
  service: CellLanguageService,
  highlighter: Highlighter,
  announce: Announce,
  actions: SymbolActions
): Extension {
  return hoverTooltip(
    async (view, pos): Promise<Tooltip | null> => {
      // The editor drops an answer once the pointer moves within the code, but not once it leaves the
      // code, so a hover the reader passed over on the way elsewhere is dropped here.
      if (performance.now() - hoverWarmth.closedAt >= HOVER_WARM_MS) {
        await wait(HOVER_DELAY_MS);
      }
      if (!checkIsPointerOver(view)) {
        return null;
      }
      const hover = prepareSymbolHover(await service.hover(view.state.doc.toString(), pos), actions, service);
      if (hover === undefined || !checkIsPointerOver(view)) {
        return null;
      }
      return {
        pos: hover.from,
        end: hover.to,
        above: true,
        create: () => {
          const tooltip = renderSymbolHover(hover, view, {
            service,
            highlighter,
            announce,
            actions,
            dismiss: () => view.dispatch({effects: closeHoverTooltips})
          });
          return {
            ...tooltip,
            destroy: () => {
              tooltip.destroy?.();
              hoverWarmth.closedAt = performance.now();
              view.dom.ownerDocument.documentElement.setAttribute(
                'data-hover-warm-until',
                String(hoverWarmth.closedAt + HOVER_WARM_MS)
              );
            }
          };
        }
      };
    },
    // The delay is the source's, above, so the warm window can skip it. Not 0: the editor reads that as
    // "use the default", 300 ms.
    {hoverTime: 1}
  );
}

/**
 * The hover at the cursor, for keyboards and touch screens. `Mod-k Mod-i` shows it, as in VS Code, and on
 * a touch screen selecting a word shows it too. Escape or any edit dismisses it.
 */
export function cursorHover(
  service: CellLanguageService,
  highlighter: Highlighter,
  announce: Announce,
  actions: SymbolActions
): Extension {
  const field = defineTooltipField<PackageHover>({
    set: setCursorHover,
    carry: (open, transaction) =>
      transaction.docChanged || transaction.selection !== undefined ? undefined : open,
    show: open => ({
      pos: open.from,
      end: open.to,
      above: true,
      create: view =>
        renderSymbolHover(open, view, {service, highlighter, announce, actions, dismiss: () => dismiss(view)})
    })
  });

  const pending = {revision: 0};
  const show = (view: EditorView): boolean => {
    const revision = ++pending.revision;
    const {doc, selection} = view.state;
    const offset = selection.main.head;
    void service.hover(doc.toString(), offset).then(answer => {
      if (
        view.plugin(viewLifetime)?.isActive !== true ||
        pending.revision !== revision ||
        view.state.doc !== doc ||
        !view.state.selection.eq(selection)
      ) {
        return;
      }
      const hover = prepareSymbolHover(answer, actions, service);
      view.dispatch({effects: setCursorHover.of(hover)});
      if (hover === undefined) {
        announce('Nothing to show here.');
        return;
      }
      announce(hover.markdown === '' ? 'Symbol actions.' : readPlainText(hover.markdown));
    });
    return true;
  };

  const dismiss = (view: EditorView): boolean => {
    pending.revision++;
    if (view.state.field(field) === undefined) {
      return false;
    }
    view.dispatch({effects: setCursorHover.of(undefined)});
    return true;
  };

  return [
    viewLifetime,
    EditorView.updateListener.of(update => {
      if (update.docChanged || update.selectionSet) {
        pending.revision++;
      }
    }),
    field,
    languageKeymap([
      {key: UNNAMED_EDITOR_KEYS.hover, run: show},
      {
        key: 'Escape',
        run: dismiss
      }
    ]),
    readMediaQuery(COARSE_POINTER_QUERY)?.matches
      ? EditorView.updateListener.of(update => {
          const selection = update.state.selection.main;
          const isWordSelection =
            !selection.empty &&
            update.state.doc.lineAt(selection.from).number === update.state.doc.lineAt(selection.to).number;
          if (
            isWordSelection &&
            update.transactions.some(transaction => transaction.isUserEvent('select.pointer'))
          ) {
            show(update.view);
          }
        })
      : []
  ];
}

/**
 * Jumps to the definition of the symbol at the cursor with `F12`, or of the symbol under a `Mod`-click.
 * A symbol with no definition to show says so through `announce`.
 */
export function goToDefinition(service: CellLanguageService, announce: Announce): Extension {
  const go = (view: EditorView, offset: number): void => followDefinition(view, offset, service, announce);
  return [
    languageKeymap([
      {
        key: computeEditorKey(SHORTCUTS.definition),
        run: view => {
          go(view, view.state.selection.main.head);
          return true;
        }
      }
    ]),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (!(event.metaKey || event.ctrlKey) || event.button !== 0) {
          return false;
        }
        const offset = view.posAtCoords({x: event.clientX, y: event.clientY});
        if (offset === null) {
          return false;
        }
        go(view, offset);
        return true;
      }
    })
  ];
}

/**
 * Suggests what the language service knows at the cursor: locals, members after a dot, globals, and the
 * exports of the cells above, which it imports on accept. Inside an import specifier it offers those
 * cells' specifiers instead.
 */
export function languageCompletionSources(
  service: CellLanguageService,
  highlighter: Highlighter,
  sourceMode: CompletionSourceMode,
  announce: Announce
): readonly CompletionSource[] {
  const languageSource = computeLanguageSource(service, highlighter, sourceMode, announce);
  if (sourceMode === 'python' || sourceMode === 'lua' || sourceMode === 'r') {
    return [languageSource];
  }
  return [
    context => completeImportSpecifier(context, service, sourceMode),
    context => completeImportableNodes(context, service, sourceMode),
    context => (context.matchBefore(IMPORT_SPECIFIER_PATTERN) === null ? languageSource(context) : null)
  ];
}

function computeLanguageSource(
  service: CellLanguageService,
  highlighter: Highlighter,
  sourceMode: CompletionSourceMode,
  announce: Announce
): CompletionSource {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const ask = readCompletionAsk(context, sourceMode);
    if (ask === undefined) {
      return null;
    }
    const askedSource = context.state.doc.toString();
    const completions = await service.complete(askedSource, context.pos, ask.triggerCharacter);
    // An answer for other text than this ask's has offsets that don't fit it.
    if (context.aborted || completions === undefined || completions.cellSource !== askedSource) {
      return null;
    }
    const items = filterCompletions(completions.items, service, sourceMode);
    const boostBySortText = computeBoostBySortText(items);
    const resolve = createResolver(service);
    const identifierPattern = sourceMode === 'python' ? PYTHON_IDENTIFIER_PATTERN : IDENTIFIER_PATTERN;
    return {
      from: completions.from,
      options: items.map(completion =>
        computeOption(completion, {
          askedSource,
          boost: boostBySortText.get(completion.sortText),
          resolve,
          highlighter,
          sourceMode,
          announce,
          view: context.view
        })
      ),
      validFor: completions.isIncomplete ? undefined : identifierPattern
    };
  };
}

function filterCompletions(
  items: readonly CellCompletion[],
  service: CellLanguageService,
  sourceMode: CompletionSourceMode
): readonly CellCompletion[] {
  if (sourceMode === 'python' || sourceMode === 'lua' || sourceMode === 'r') {
    return items;
  }
  const importable = new Set(service.readImportableSpecifiers().map(entry => entry.specifier));
  return items.filter(
    completion => completion.source === undefined || checkIsImportableSource(completion.source, importable)
  );
}

/**
 * Whether to ask at all, and with which trigger character: a word typed, a character after which members
 * or paths follow, or an explicit ask. A word sends none, since the service completes the word.
 */
function readCompletionAsk(
  context: CompletionContext,
  sourceMode: CompletionSourceMode
): {readonly triggerCharacter: string | undefined} | undefined {
  if (sourceMode === 'r') {
    return {triggerCharacter: undefined};
  }
  const word = context.matchBefore(sourceMode === 'python' ? PYTHON_WORD_BEFORE_CURSOR : WORD_BEFORE_CURSOR);
  if (word !== null) {
    return {triggerCharacter: undefined};
  }
  const characterBefore = context.state.sliceDoc(context.pos - 1, context.pos);
  if (TRIGGER_CHARACTERS.has(characterBefore)) {
    return {triggerCharacter: characterBefore};
  }
  return context.explicit ? {triggerCharacter: undefined} : undefined;
}

/** Successful details are reusable for the same text. Cancellation must leave the next ask free to retry. */
function createResolver(service: CellLanguageService): Resolve {
  const resolved = new Map<
    CellCompletion,
    {source: string; answer: Promise<ResolvedCompletion | undefined>}
  >();
  return (completion, source) => {
    const known = resolved.get(completion);
    if (known?.source === source) {
      return known.answer;
    }
    const answer = service.resolve(source, completion.item).then(details => {
      if (details === undefined && resolved.get(completion)?.answer === answer) {
        resolved.delete(completion);
      }
      return details;
    });
    resolved.set(completion, {source, answer});
    return answer;
  };
}

function computeOption(
  completion: CellCompletion,
  {
    askedSource,
    boost,
    resolve,
    highlighter,
    sourceMode,
    announce,
    view
  }: {
    readonly askedSource: string;
    readonly boost: number | undefined;
    readonly resolve: Resolve;
    readonly highlighter: Highlighter;
    readonly sourceMode: CompletionSourceMode;
    readonly announce: Announce;
    readonly view: EditorView | undefined;
  }
): Completion {
  return {
    label: completion.label,
    detail: completion.source ?? completion.labelDetail,
    type: completion.kind === undefined ? undefined : COMPLETION_TYPES[completion.kind],
    boost,
    info: async () => {
      const details = await resolve(completion, askedSource);
      const docs = renderCompletionDocs(
        details?.detail ?? completion.detail,
        details?.documentation,
        highlighter,
        LANGUAGE_DOCS_CLASS,
        sourceMode === 'markdown' ? 'typescript' : sourceMode
      );
      if (docs !== undefined && view !== undefined) {
        dismissDocsOnEscape(docs, () => {
          closeCompletion(view);
          view.focus();
        });
      }
      return docs ?? null;
    },
    apply: (view, applied, from, to) => {
      if (completion.source === undefined) {
        applyCompletion(view, applied, completion, from, to, [], sourceMode);
        return;
      }
      if (view.plugin(viewLifetime) === null) {
        view.dispatch({effects: StateEffect.appendConfig.of(viewLifetime)});
      }
      const lifetime = view.plugin(viewLifetime);
      // An auto-import's import line comes with its details, which hold only for the text as it is now,
      // so accepting asks for them afresh when the text has moved on.
      const sourceAtAccept = view.state.doc.toString();
      void resolve(completion, sourceAtAccept).then(details => {
        if (lifetime?.isActive !== true || view.state.doc.toString() !== sourceAtAccept) {
          return;
        }
        if (sourceMode === 'python' && details?.cellSource !== sourceAtAccept) {
          announce('That completion expired, so choose it again.');
          startCompletion(view);
          return;
        }
        const additionalEdits = details?.cellSource === sourceAtAccept ? details.additionalEdits : [];
        applyCompletion(view, applied, completion, from, to, additionalEdits, sourceMode);
      });
    }
  };
}

/** Keeps commands available when the checker has only an uninformative type placeholder. */
function prepareSymbolHover(
  hover: PackageHover | undefined,
  actions: SymbolActions,
  service: CellLanguageService
): PackageHover | undefined {
  if (hover === undefined) {
    return undefined;
  }
  const content = hover.markdown.trim();
  const signature = /^```\w*\s*\n([\s\S]*?)\n```$/.exec(content)?.[1]?.trim() ?? content;
  const markdown = ['', 'Unknown', 'Any', 'any'].includes(signature) ? '' : hover.markdown;
  const hasActions =
    (actions !== 'docs-only' && hover.hasDefinition === true) ||
    (hover.pinned !== undefined && service.openPackage !== undefined);
  if (markdown === '' && !hasActions) {
    return undefined;
  }
  return {...hover, markdown};
}

/** @sideEffect Mounts documentation and shared symbol commands in CodeMirror's tooltip. */
function renderSymbolHover(
  hover: PackageHover,
  view: EditorView,
  {
    service,
    highlighter,
    announce,
    actions: actionMode,
    dismiss
  }: {
    readonly service: CellLanguageService;
    readonly highlighter: Highlighter;
    readonly announce: Announce;
    readonly actions: SymbolActions;
    readonly dismiss: () => void;
  }
): TooltipView {
  const root = renderLanguageDocs(hover.markdown, highlighter, LANGUAGE_DOCS_CLASS);
  if (hover.markdown === '') {
    root.setAttribute('aria-label', 'Symbol actions');
  }
  const close = (): void => {
    dismiss();
  };
  dismissDocsOnEscape(root, () => {
    close();
    view.focus();
  });
  if (
    appendPackageAction(root, hover, service, () => {
      close();
      view.focus();
    })
  ) {
    return {dom: root};
  }
  if (actionMode === 'docs-only' || hover.hasDefinition !== true) {
    return {dom: root};
  }
  const actions = document.createElement('div');
  actions.className = 'cm-typerion-symbol-actions';
  const buttons = createRoot(actions);
  const onDefinition = (): void => {
    close();
    followDefinition(view, hover.from, service, announce);
  };
  flushSync(() => {
    buttons.render(
      actionMode === 'definition'
        ? createElement(DefinitionHoverActions, {onDefinition})
        : createElement(SymbolHoverActions, {
            onDefinition,
            onReferences: () => {
              close();
              openReferencesAt(view, hover.from);
            },
            onRename: () => {
              close();
              openRenameAt(view, hover.from);
            }
          })
    );
  });
  root.append(actions);
  // CodeMirror can retire a tooltip during its host's React commit.
  return {dom: root, destroy: () => queueMicrotask(() => buttons.unmount())};
}

/** @sideEffect Adds the pin's author action to pointer and cursor documentation. */
function appendPackageAction(
  root: HTMLElement,
  hover: PackageHover,
  service: CellLanguageService,
  close: () => void
): boolean {
  const {pinned} = hover;
  const open = service.openPackage;
  if (pinned === undefined || open === undefined) {
    return false;
  }
  const actions = document.createElement('div');
  actions.className = 'cm-typerion-docs-actions';
  actions.append(
    renderAction('Change version…', () => {
      close();
      open(pinned);
    })
  );
  root.append(actions);
  return true;
}

/** @sideEffect Shows the definition at `offset`, or says why there's none. */
function followDefinition(
  view: EditorView,
  offset: number,
  service: CellLanguageService,
  announce: Announce
): void {
  void service.goToDefinition(view.state.doc.toString(), offset).then(refusal => {
    if (refusal !== undefined) {
      announce(refusal);
    }
  });
}

function renderAction(label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function checkIsPointerOver(view: EditorView): boolean {
  return readMediaQuery(HOVER_POINTER_QUERY)?.matches === true && view.dom.matches(':hover');
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Replaces the typed word with the completion, applies any edits that come with it, and puts the cursor
 * after the inserted text.
 * @sideEffect Dispatches a transaction to `view`.
 */
function applyCompletion(
  view: EditorView,
  applied: Completion,
  completion: CellCompletion,
  from: number,
  to: number,
  additionalEdits: readonly CellEdit[],
  sourceMode: CompletionSourceMode
): void {
  const {insert} = completion.edit;
  const editTo = sourceMode === 'python' ? to : Math.max(to, completion.edit.to);
  const main = {
    from: sourceMode === 'python' ? from : completion.edit.from,
    to: sourceMode === 'typescript' ? extendOverClosedBrace(view.state, editTo, insert) : editTo,
    insert
  };
  const changes = view.state.changes([...additionalEdits, main]);
  view.dispatch({
    changes,
    selection: {anchor: changes.mapPos(main.to, 1)},
    annotations: pickedCompletion.of(applied),
    userEvent: 'input.complete',
    scrollIntoView: true
  });
}

/**
 * Where a completed import statement's edit ends. Typing `import {` closes the brace after the cursor,
 * and a statement that brings its own braces replaces that one too, so none is left over.
 */
function extendOverClosedBrace(state: EditorState, to: number, insert: string): number {
  if (!IMPORT_STATEMENT_START.test(insert)) {
    return to;
  }
  const line = state.doc.lineAt(to);
  return CLOSED_BRACE_AFTER.test(state.sliceDoc(to, line.to)) ? line.to : to;
}

/**
 * An auto-import may name a cell above this one, a node, or a package. Anything else, such as a cell
 * below or a path into a package's fetched declarations, can't run in the notebook.
 */
function checkIsImportableSource(source: string, importable: ReadonlySet<string>): boolean {
  if (source.startsWith('typerion:')) {
    return true;
  }
  if (source.includes(':')) {
    return importable.has(source);
  }
  return PACKAGE_SPECIFIER_PATTERN.test(source);
}

/** Turns the language service's sort keys into boosts. Lower keys rank higher. */
function computeBoostBySortText(completions: readonly CellCompletion[]): ReadonlyMap<string, number> {
  const sortTexts = [...new Set(completions.map(completion => completion.sortText))].toSorted();
  return new Map(
    sortTexts.map((sortText, rank) => [sortText, Math.max(-MAX_BOOST, MAX_BOOST - rank * BOOST_STEP)])
  );
}

/**
 * Offers every cell this one may import, and the built-ins, while an import specifier is typed, as in
 * `from '` or `import('`. The list opens once the typed text could begin one, so a package name gets none.
 */
function completeImportSpecifier(
  context: CompletionContext,
  service: CellLanguageService,
  sourceMode: CompletionSourceMode
): CompletionResult | null {
  const typed = readTypedSpecifier(context, sourceMode);
  if (typed === undefined) {
    return null;
  }
  const options = service
    .readImportableSpecifiers()
    .filter(
      entry =>
        entry.specifier.startsWith(typed.text) || typed.text.startsWith(entry.specifier.split(':')[0] ?? '')
    );
  if (options.length === 0) {
    return null;
  }
  return {
    from: typed.from,
    options: options.map(entry => toSpecifierOption(entry, computeLocalBoost(entry))),
    validFor: SPECIFIER_VALID_FOR
  };
}

/**
 * Offers the host's notebooks that could complete the typed specifier, once typing pauses. An answer the
 * text has moved past, or a host that fails, adds nothing, so the cells above stand as they are.
 */
async function completeImportableNodes(
  context: CompletionContext,
  service: CellLanguageService,
  sourceMode: CompletionSourceMode
): Promise<CompletionResult | null> {
  const typed = readTypedSpecifier(context, sourceMode);
  if (typed === undefined) {
    return null;
  }
  const signal = computeQuerySignal(context);
  if (!(await waitForPause(NODE_QUERY_PAUSE_MS, signal))) {
    return null;
  }
  const nodes = await service.searchImportableNodes(typed.text, signal).catch(() => NO_SPECIFIERS);
  if (signal.aborted || nodes.length === 0) {
    return null;
  }
  return {
    from: typed.from,
    options: nodes
      .slice(0, MAX_HOST_SUGGESTIONS)
      .map(entry => toSpecifierOption(entry, NODE_SPECIFIER_BOOST)),
    validFor: SPECIFIER_VALID_FOR
  };
}

/** The specifier typed so far and where it starts, or none outside an import's quotes. */
function readTypedSpecifier(
  context: CompletionContext,
  sourceMode: CompletionSourceMode
): {readonly from: number; readonly text: string} | undefined {
  const match = context.matchBefore(IMPORT_SPECIFIER_PATTERN);
  if (match === null) {
    return undefined;
  }
  if (
    sourceMode === 'markdown' &&
    !listTextExpressionSpans(context.state.doc.toString()).some(
      span => match.from >= span.from && context.pos <= span.to
    )
  ) {
    return undefined;
  }
  const text = IMPORT_SPECIFIER_PATTERN.exec(match.text)?.[2] ?? '';
  return {from: match.to - text.length, text};
}

function computeLocalBoost(entry: ImportableSpecifier): number {
  return entry.specifier.startsWith('cell:') ? CELL_SPECIFIER_BOOST : BUILT_IN_SPECIFIER_BOOST;
}

function toSpecifierOption(entry: ImportableSpecifier, boost: number): Completion {
  return {label: entry.specifier, type: 'variable', detail: entry.detail, boost};
}

/** A signal that aborts when CodeMirror drops this query, as it does at the next edit. */
function computeQuerySignal(context: CompletionContext): AbortSignal {
  const controller = new AbortController();
  context.addEventListener('abort', () => controller.abort(), {onDocChange: true});
  return controller.signal;
}

/** Waits `ms`, unless `signal` aborts first, and says whether the wait ran its course. */
function waitForPause(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(true), ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve(false);
      },
      {once: true}
    );
  });
}
