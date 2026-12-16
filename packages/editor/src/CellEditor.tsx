import type {Extension} from '@codemirror/state';
import {Button, KeyboardHint, announce} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState} from 'react';
import type {KeyboardEvent as ReactKeyboardEvent, ReactNode} from 'react';
import {flushSync} from 'react-dom';

import type {CellEditorLanguage, CellEditorView} from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {EDITING_LANGUAGES} from '#/editingLanguages.ts';
import {EDITOR_EXIT_HINT, EDITOR_EXIT_HINT_ID, EDITOR_KEYBOARD_HINT_ID} from '#/EditorKeyboardHint.tsx';
import {computeExampleSelection, readFirstCellExample} from '#/firstCellExample.ts';
import {useKeyBindings} from '#/keyBindings.ts';
import {trackCodeFocus} from '#/lib/codeFocus.ts';
import {createNearScreenObserver} from '#/lib/nearScreen.ts';
import {computeTypedCharacters, splitCharacters} from '#/standInTyping.ts';
import type {KeyBindings} from '#/state/preferences.ts';
import {useEditorSelector, useEditorStore} from '#/state/store.ts';
import type {EditorState} from '#/state/store.ts';
import type {CellEditorLinks} from '#/types/source.ts';
import {readEntryColumn, VIM_ENTER_EVENT} from '#/vimCells.ts';
import type {VimEntry} from '#/vimCells.ts';
import {loadEditorVim} from '#/vimLoad.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type EditorBindings = {
  readonly bindings: Extension | undefined;
  readonly problem: string | undefined;
};

type EditorKeyBindings = EditorBindings & {readonly mode: KeyBindings};

type StandInArrival = {
  entry: VimEntry | undefined;
  typed: readonly string[];
  selection?: {from: number; to: number};
};

/*
 * Constants.
 */

const STANDARD_BINDINGS: EditorBindings = {bindings: [], problem: undefined};

/** Most notebooks keep eager editors. Longer ones open on demand. */
const EAGER_EDITOR_CELL_LIMIT = 40;

/*
 * Components.
 */

/**
 * A CodeMirror editor for one cell. It owns live code, while Markdown also reports edits to its
 * preview. Its code loads after hydration. The server-rendered stand-in matches its wrapping and
 * gutter, so the swap moves nothing.
 */
export function CellEditor({
  cell,
  readSource,
  problems,
  checkedSource,
  links,
  example
}: {
  /** The canonical cell's opening text, not the editor's live source. */
  readonly cell: {
    readonly name: string;
    readonly language: CellEditorLanguage;
    readonly source: string;
  };
  /** The source when the editor loads, which may hold edits made since the page rendered. */
  readonly readSource: () => string;
  readonly problems: readonly CellProblem[];
  /**
   * The source `problems` were found in. Once the text has moved on, CodeMirror's own underlines, mapped
   * through each edit, stay until the next check lands, rather than ones placed at offsets that moved.
   */
  readonly checkedSource: string | undefined;
  readonly links: CellEditorLinks<CellEditorView>;
  /** Offered only in a fresh notebook's first cell. */
  readonly example?: () => void;
}) {
  const keyBindings = useEditorKeyBindings();
  const onSourceChange = (source: string): void => {
    example?.();
    links.onSourceChange(source);
  };
  const {hostRef, view, insertExample} = useMountedCellEditor(
    cell,
    readSource,
    {...links, onSourceChange},
    keyBindings
  );
  const {suggestion, exampleHintId, dismissExample, acceptExample, handleKeyDown} = useCellExample(
    cell,
    readSource,
    example,
    source => insertExample(source)
  );
  const descriptionId =
    suggestion === undefined ? EDITOR_KEYBOARD_HINT_ID : `${EDITOR_EXIT_HINT_ID} ${exampleHintId}`;
  const isLoadingBindings = keyBindings.bindings === undefined && keyBindings.problem === undefined;
  useLayoutEffect(() => {
    view?.setKeyBindings(keyBindings.bindings);
  }, [view, keyBindings.bindings]);
  useLayoutEffect(() => {
    hostRef.current
      ?.querySelector('.cm-content, [data-editor-stand-in]')
      ?.setAttribute('aria-describedby', descriptionId);
  }, [hostRef, view, descriptionId]);
  useEffect(() => {
    view?.relabel(computeEditorLabel(cell.name, cell.language));
  }, [view, cell.name, cell.language]);

  useEditorProblems(view, {readSource, checkedSource, problems, onApplyFix: links.onApplyFix});

  return (
    <div
      className={editorHost}
      data-cell-editor=""
      data-example={suggestion === undefined ? undefined : ''}
      aria-busy={isLoadingBindings}
      onPasteCapture={dismissExample}
      onKeyDownCapture={handleKeyDown}
    >
      <ExampleEditor source={suggestion} hintId={exampleHintId} onAccept={acceptExample}>
        <KeyboardHint hint={EDITOR_EXIT_HINT}>
          {hint => (
            <>
              <div ref={hostRef} className={editorMount}>
                {view === undefined && (
                  <EditorStandIn
                    source={cell.source}
                    label={computeEditorLabel(cell.name, cell.language)}
                    language={cell.language}
                  />
                )}
              </div>
              <div className={editorStatus} aria-hidden="true" data-editor-status="">
                {hint}
                {suggestion !== undefined && (
                  <span className={exampleKeyHint} data-example-key-hint="">
                    Tab to use
                  </span>
                )}
                <span className={editorMode} data-editor-vim-mode="" hidden />
              </div>
            </>
          )}
        </KeyboardHint>
      </ExampleEditor>
      {keyBindings.problem !== undefined && (
        <p className={standIn} role="alert">
          {keyBindings.problem}
        </p>
      )}
    </div>
  );
}

function ExampleEditor({
  source,
  hintId,
  onAccept,
  children
}: {
  source: string | undefined;
  hintId: string;
  onAccept: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <div className={editorSurface}>
        {children}
        {source !== undefined && (
          <div className={exampleGhost} aria-hidden="true" data-example-ghost="">
            <div className={standInGutter} style={{visibility: 'hidden'}}>
              {source.split('\n').map((_, index) => (
                <div key={index}>{index + 1}</div>
              ))}
            </div>
            <pre className={exampleCode}>
              <code>{source}</code>
            </pre>
          </div>
        )}
      </div>
      {source !== undefined && (
        <div className={examplePrompt} role="note">
          <span id={hintId} className={exampleDescription}>
            Optional slider example. Tab accepts it.
          </span>
          <Button variant="quiet" size="sm" className={exampleAction} onPress={onAccept}>
            Use this example
          </Button>
        </div>
      )}
    </>
  );
}

/** Keeps the hydration swap still for wrapped prose and numbered code. */
function EditorStandIn({
  source,
  label,
  language
}: {
  source: string;
  label: string;
  language: CellEditorLanguage;
}) {
  const lineNumbers = EDITING_LANGUAGES[language].hasLineNumbers
    ? source.split('\n').map((_, index) => index + 1)
    : undefined;
  const prompt = source === '' ? EDITING_LANGUAGES[language].prompt : undefined;
  return (
    <div className={standIn}>
      {lineNumbers !== undefined && (
        <div className={standInGutter} aria-hidden="true">
          {lineNumbers.map(lineNumber => (
            <div key={lineNumber}>{lineNumber}</div>
          ))}
        </div>
      )}
      {/* Focusable, so a keyboard can scroll a long line before the editor loads. */}
      <pre
        ref={trackCodeFocus}
        className={standInCode}
        data-editor-stand-in=""
        tabIndex={0}
        role="region"
        aria-label={label}
        aria-describedby={EDITOR_KEYBOARD_HINT_ID}
        data-language={language}
      >
        <code>
          {prompt === undefined ? (
            source
          ) : (
            <span className={emptyPrompt} data-empty-prompt="">
              {prompt}
            </span>
          )}
        </code>
      </pre>
    </div>
  );
}

/*
 * Styles.
 */

/**
 * The browser keeps the scroll still around an anchor node as layout changes. A node of the stand-in
 * could be that anchor, and its removal would move the page by the editor's height, so none may be.
 */
const editorHost = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 'none',
  backgroundColor: 'code.bg',
  overflowAnchor: 'none',
  '&[data-example] .cm-placeholder, &[data-example] [data-empty-prompt]': {
    visibility: 'hidden'
  },
  '&:has(.cm-content:focus-visible, [data-editor-stand-in]:focus-visible)': {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'calc(-1 * {spacing.focusRing.offset})'
  }
});

const standIn = css({
  display: 'flex',
  paddingBlockStart: 'code',
  paddingBlockEnd: 'code.end',
  overflowX: 'auto',
  color: 'code.text',
  fontFamily: 'code',
  fontSize: 'code',
  lineHeight: 'code',
  _pointerCoarse: {fontSize: 'field'}
});

const standInGutter = css({
  flexShrink: '0',
  minWidth: 'gutter',
  paddingInlineStart: 'gutter.start',
  paddingInlineEnd: 'gutter.end',
  textAlign: 'right',
  color: 'text.muted'
});

const standInCode = css({
  paddingInline: 'code',
  font: 'inherit',
  minHeight: 'calc(1em * {lineHeights.code})',
  tabSize: '2',
  '&[data-language=md], &[data-language=bibtex]': {
    minWidth: 'none',
    flex: '1',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere'
  }
});

const emptyPrompt = css({color: 'text.muted'});

const editorSurface = css({
  flex: '1',
  display: 'grid',
  minWidth: 'none',
  '& > *': {
    gridArea: '1 / 1',
    minWidth: 'none'
  }
});

/** The stand-in and CodeMirror fill the hint wrapper's flex column without another layout box. */
const editorMount = css({
  display: 'contents',
  '& > *': {flex: '1', minWidth: 'none'}
});

/**
 * Sits in the code's end padding, so it never covers code. Parts that cannot fit wrap below the clipped
 * line, as cell header statuses do.
 */
const editorStatus = css({
  position: 'absolute',
  bottom: 'none',
  insetInline: 'code',
  height: 'statusLine',
  display: 'flex',
  flexDirection: 'row-reverse',
  flexWrap: 'wrap',
  columnGap: 'cell.gap.narrow',
  overflow: 'hidden',
  pointerEvents: 'none',
  fontFamily: 'body',
  fontSize: 'status',
  lineHeight: 'body',
  color: 'text.muted',
  whiteSpace: 'nowrap',
  '& > [data-keyboard-hint]': {flexShrink: '0'}
});

const editorMode = css({
  flexShrink: '0',
  marginInlineEnd: 'auto',
  fontFamily: 'code',
  '&[hidden]': {display: 'none'}
});

/** Touch has no Tab, so a coarse pointer gets the example's button instead. */
const exampleKeyHint = css({
  flexShrink: '0',
  fontFamily: 'code',
  _pointerCoarse: {display: 'none'}
});

const exampleGhost = css({
  position: 'relative',
  display: 'flex',
  paddingBlockStart: 'code',
  paddingBlockEnd: 'code.end',
  overflowX: 'hidden',
  pointerEvents: 'none',
  color: 'text.muted',
  fontFamily: 'code',
  fontSize: 'code',
  lineHeight: 'code',
  _pointerCoarse: {fontSize: 'field'}
});

const exampleCode = css({
  flex: '1',
  minWidth: 'none',
  paddingInline: 'code',
  font: 'inherit',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  tabSize: '2'
});

const exampleDescription = css({srOnly: true});

/** On a fine pointer only its hidden note remains, which takes no room, since Tab accepts the example. */
const examplePrompt = css({
  display: 'flex',
  alignItems: 'center',
  paddingInline: 'code',
  _pointerCoarse: {paddingBlock: 'control.gap'}
});

const exampleAction = css({display: 'none', _pointerCoarse: {display: 'inline-flex'}});

/*
 * Hooks.
 */

/** Keeps mapped underlines until a check catches up, without redrawing them when a fix callback changes. */
function useEditorProblems(
  view: CellEditorView | undefined,
  {
    readSource,
    checkedSource,
    problems,
    onApplyFix
  }: Pick<Parameters<typeof CellEditor>[0], 'readSource' | 'checkedSource' | 'problems'> & {
    onApplyFix: CellEditorLinks['onApplyFix'];
  }
) {
  const readIsCurrent = useEffectEvent(() => readSource() === checkedSource);
  const applyFixRef = useRef(onApplyFix);
  useLayoutEffect(() => {
    applyFixRef.current = onApplyFix;
  });
  const hasFixes = onApplyFix !== undefined;
  useEffect(() => {
    if (view !== undefined && readIsCurrent()) {
      view.showProblems(
        problems,
        hasFixes ? (problem, fix) => applyFixRef.current?.(problem, fix) : undefined
      );
    }
  }, [view, problems, hasFixes]);
}

function useCellExample(
  cell: Parameters<typeof CellEditor>[0]['cell'],
  readSource: () => string,
  onDismiss: (() => void) | undefined,
  insert: (source: string) => void
) {
  const [hasEdited, setHasEdited] = useState(false);
  const exampleHintId = useId();
  const escapeTab = useRef(false);
  const suggestion =
    onDismiss !== undefined && !hasEdited && cell.source === ''
      ? readFirstCellExample(cell.language)
      : undefined;
  const dismissExample = (): void => {
    if (onDismiss !== undefined && !hasEdited) {
      setHasEdited(true);
      onDismiss();
    }
  };
  const acceptExample = (): void => {
    if (suggestion !== undefined && readSource() === '') {
      dismissExample();
      insert(suggestion);
      announce('Example inserted.');
    }
  };
  const handleKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.key === 'Escape') {
      escapeTab.current = true;
      return;
    }
    if (suggestion !== undefined && !escapeTab.current && checkAcceptsExample(event)) {
      event.preventDefault();
      event.stopPropagation();
      acceptExample();
    }
    if (checkEditsSource(event)) {
      dismissExample();
    }
    escapeTab.current = false;
  };
  return {suggestion, exampleHintId, dismissExample, acceptExample, handleKeyDown};
}

function checkAcceptsExample(event: ReactKeyboardEvent): boolean {
  const hasModifier = [event.shiftKey, event.ctrlKey, event.metaKey, event.altKey].some(Boolean);
  return event.key === 'Tab' && !hasModifier && !event.nativeEvent.isComposing && checkIsSourceTarget(event);
}

function checkEditsSource(event: ReactKeyboardEvent): boolean {
  const isEditingKey = event.key.length === 1 || ['Backspace', 'Delete'].includes(event.key);
  return isEditingKey && !event.ctrlKey && !event.metaKey && checkIsSourceTarget(event);
}

function checkIsSourceTarget(event: ReactKeyboardEvent): boolean {
  return (
    event.target instanceof Element && event.target.closest('.cm-content, [data-editor-stand-in]') !== null
  );
}

/**
 * Owns one editor mount, including focus and Vim arrivals while its module is still loading.
 * @sideEffect Mounts and destroys the editor.
 */
function useMountedCellEditor(
  cell: Parameters<typeof CellEditor>[0]['cell'],
  readSource: () => string,
  links: CellEditorLinks<CellEditorView>,
  keyBindings: EditorKeyBindings
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<CellEditorView | undefined>(undefined);
  const store = useEditorStore();
  const isLongNotebook = useEditorSelector(checkIsLongNotebook);
  const [isWanted, setIsWanted] = useState(false);
  const arrivals = useRef<StandInArrival>({entry: undefined, typed: []});
  // Replayed text bypasses CodeMirror's read-only guard, so Vim commands must never enter it.
  const rememberTyping = useEffectEvent((typed: readonly string[]) => {
    if (keyBindings.mode === 'standard') {
      arrivals.current.typed = typed;
    }
  });
  // CodeMirror reaches current notebook ownership without rebuilding its document or history.
  const handleSourceChange = useEffectEvent((source: string) => links.onSourceChange(source));
  const handleTypingLineChange = useEffectEvent((line: number | undefined) =>
    links.onTypingLineChange?.(line)
  );
  const handleRun = useEffectEvent(() => links.onRun());
  const handleRunAndAdvance = useEffectEvent(() => links.onRunAndAdvance?.());
  const handleViewChange = useEffectEvent((next: CellEditorView | undefined) => links.onViewChange(next));
  const readOpening = useEffectEvent(() => ({
    source: readSource(),
    label: computeEditorLabel(cell.name, cell.language),
    language: cell.language,
    keyBindings: keyBindings.bindings,
    languageService: links.languageService,
    citations: links.citations,
    onRunAndAdvance: links.onRunAndAdvance === undefined ? undefined : handleRunAndAdvance
  }));

  const isStandingIn = view === undefined;
  const {subscribeToReveals} = links;
  useEffect(() => {
    if (!isStandingIn) {
      return;
    }
    const host = hostRef.current;
    if (host === null) {
      throw new Error('A cell editor rendered without its host element.');
    }
    const want = () => setIsWanted(true);
    const demand = {isCurrent: true};
    const onEnter = (event: Event) => {
      arrivals.current.entry = (event as CustomEvent<VimEntry>).detail;
      want();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const typed = computeTypedCharacters(arrivals.current.typed, event);
      if (typed === undefined) {
        return;
      }
      event.preventDefault();
      want();
      rememberTyping(typed);
    };
    const onPaste = (event: ClipboardEvent) => {
      event.preventDefault();
      want();
      rememberTyping([
        ...arrivals.current.typed,
        ...splitCharacters(event.clipboardData?.getData('text/plain') ?? '')
      ]);
    };
    const observer = isLongNotebook ? createNearScreenObserver(host.ownerDocument, want) : undefined;
    // Observe the row because WebKit can skip layout of an off-screen row's descendants.
    observer?.observe(host.closest('[data-cell]') ?? host.closest('[data-cell-editor]')!);
    if (!isLongNotebook) {
      // The notebook lays out Redux in its parent effect, after the cells' first effects.
      queueMicrotask(() => {
        if (demand.isCurrent && !checkIsLongNotebook(store.getState())) {
          want();
        }
      });
    }
    host.addEventListener('focusin', want);
    host.addEventListener('pointerdown', want);
    host.addEventListener(VIM_ENTER_EVENT, onEnter, {capture: true});
    host.addEventListener('keydown', onKeyDown);
    host.addEventListener('paste', onPaste);
    const stopReveals = subscribeToReveals?.(want);
    return () => {
      demand.isCurrent = false;
      observer?.disconnect();
      stopReveals?.();
      host.removeEventListener('focusin', want);
      host.removeEventListener('pointerdown', want);
      host.removeEventListener(VIM_ENTER_EVENT, onEnter, {capture: true});
      host.removeEventListener('keydown', onKeyDown);
      host.removeEventListener('paste', onPaste);
    };
  }, [isStandingIn, isLongNotebook, subscribeToReveals, store]);

  useEffect(() => {
    if (!isWanted) {
      return;
    }
    const host = hostRef.current;
    if (host === null) {
      throw new Error('A cell editor rendered without its host element.');
    }
    const mount: {isCurrent: boolean; view: CellEditorView | undefined} = {
      isCurrent: true,
      view: undefined
    };
    void import('#/cellEditorView.ts').then(({createCellEditorView}) => {
      if (!mount.isCurrent) {
        return;
      }
      const opening = readOpening();
      const intent = host.contains(host.ownerDocument.activeElement) ? 'focus' : 'select';
      mount.view = createCellEditorView({
        parent: host,
        ...opening,
        onSourceChange: handleSourceChange,
        onRun: handleRun,
        onTypingLineChange: handleTypingLineChange
      });
      // The stand-in and the editor share one name and one place, so the stand-in leaves in this same
      // change. A later render would leave both in the document, read twice and stacked, for a moment.
      const mounted = mount.view;
      flushSync(() => setView(mounted));
      const arrived = arrivals.current;
      if (arrived.entry !== undefined) {
        mount.view.reveal(computeEntrySpan(opening.source, arrived.entry), intent);
      } else if (intent === 'focus') {
        mount.view.focus();
      }
      if (arrived.typed.length > 0) {
        mount.view.type(arrived.typed.join(''));
        if (arrived.selection !== undefined) {
          mount.view.reveal(arrived.selection, 'focus');
        }
      }
      arrivals.current = {entry: undefined, typed: []};
      // A newer registry reveal wins over the stand-in arrival replayed above.
      handleViewChange(mount.view);
    });
    return () => {
      mount.isCurrent = false;
      handleViewChange(undefined);
      mount.view?.destroy();
      setView(undefined);
    };
  }, [isWanted]);
  const insertExample = (source: string): void => {
    const selection = computeExampleSelection(source);
    if (view !== undefined) {
      view.type(source);
      view.reveal(selection, 'focus');
      return;
    }
    arrivals.current = {entry: undefined, typed: splitCharacters(source), selection};
    setIsWanted(true);
  };
  return {hostRef, view, insertExample};
}

/**
 * Requested Vim stays unavailable rather than interpreting commands as text.
 * @sideEffect Loads Vim bindings.
 */
function useEditorKeyBindings(): EditorKeyBindings {
  const keyBindings = useKeyBindings();
  const [vim, setVim] = useState<EditorBindings>({bindings: undefined, problem: undefined});
  useEffect(() => {
    if (keyBindings === 'standard' || vim.bindings !== undefined) {
      return;
    }
    const load = {isCurrent: true};
    void loadEditorVim().then(
      ({computeVimBindings}) => {
        if (load.isCurrent) {
          setVim({bindings: computeVimBindings(), problem: undefined});
        }
      },
      () => {
        if (load.isCurrent) {
          setVim({
            bindings: undefined,
            problem:
              "Vim couldn't load its key bindings. Reload the page, or turn off Vim key bindings in Settings."
          });
        }
      }
    );
    return () => {
      load.isCurrent = false;
    };
  }, [keyBindings, vim.bindings]);
  return {...(keyBindings === 'standard' ? STANDARD_BINDINGS : vim), mode: keyBindings};
}

/*
 * Helpers.
 */

function checkIsLongNotebook(state: EditorState): boolean {
  return state.notebook.rows.ids.length > EAGER_EDITOR_CELL_LIMIT;
}

function computeEditorLabel(cellName: string, language: CellEditorLanguage): string {
  const label = EDITING_LANGUAGES[language].editorLabel;
  switch (label) {
    case 'sources':
      return 'Notebook sources';
    case 'html-shell':
      return `HTML shell of cell ${cellName}`;
    case 'css-shell':
      return `CSS shell of cell ${cellName}`;
    case 'source':
      return `Source of cell ${cellName}`;
    default: {
      const unreachable: never = label;
      return unreachable;
    }
  }
}

function computeEntrySpan(source: string, entry: VimEntry): {readonly from: number; readonly to: number} {
  const from = entry.edge === 'first' ? 0 : source.lastIndexOf('\n') + 1;
  const newline = source.indexOf('\n', from);
  const end = newline === -1 ? source.length : newline;
  const head = from + Math.min(readEntryColumn(entry, 'character'), end - from);
  return {from: head, to: head};
}
