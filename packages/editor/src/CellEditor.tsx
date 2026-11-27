import type {Extension} from '@codemirror/state';
import {useEffect, useEffectEvent, useLayoutEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';

import {EDITOR_PROMPTS} from '#/cellEditorPrompt.ts';
import type {CellEditorLanguage, CellEditorView} from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {EditorKeyboardHint, EDITOR_KEYBOARD_HINT_ID} from '#/EditorKeyboardHint.tsx';
import {useKeyBindings} from '#/keyBindings.ts';
import {trackCodeFocus} from '#/lib/codeFocus.ts';
import {createNearScreenObserver} from '#/lib/nearScreen.ts';
import {computeTypedCharacters, splitCharacters} from '#/standInTyping.ts';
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

type StandInArrival = {
  entry: VimEntry | undefined;
  typed: readonly string[];
};

/*
 * Constants.
 */

const STANDARD_BINDINGS: EditorBindings = {bindings: [], problem: undefined};

/** Most notebooks keep eager editors. Longer ones preserve the PoC's demand-driven opening. */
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
  links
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
}) {
  const keyBindings = useEditorKeyBindings();
  const {hostRef, view} = useMountedCellEditor(cell, readSource, links, keyBindings.bindings);
  const isLoadingBindings = keyBindings.bindings === undefined && keyBindings.problem === undefined;
  useLayoutEffect(() => {
    view?.setKeyBindings(keyBindings.bindings);
  }, [view, keyBindings.bindings]);
  useEffect(() => {
    view?.relabel(computeEditorLabel(cell.name, cell.language));
  }, [view, cell.name, cell.language]);

  const readIsCurrent = useEffectEvent(() => readSource() === checkedSource);
  // The latest links' fix, read when a tooltip's button is pressed, so new links don't redraw underlines.
  const applyFixRef = useRef(links.onApplyFix);
  useLayoutEffect(() => {
    applyFixRef.current = links.onApplyFix;
  });
  const hasFixes = links.onApplyFix !== undefined;
  useEffect(() => {
    if (view !== undefined && readIsCurrent()) {
      view.showProblems(
        problems,
        hasFixes ? (problem, fix) => applyFixRef.current?.(problem, fix) : undefined
      );
    }
  }, [view, problems, hasFixes]);

  return (
    <div className={editorHost} data-cell-editor="" aria-busy={isLoadingBindings}>
      <div ref={hostRef}>
        {view === undefined && (
          <EditorStandIn
            source={cell.source}
            label={computeEditorLabel(cell.name, cell.language)}
            language={cell.language}
          />
        )}
      </div>
      <EditorKeyboardHint placement="inline" />
      {isLoadingBindings && (
        <p className={standIn} role="status">
          Loading Vim key bindings…
        </p>
      )}
      {keyBindings.problem !== undefined && (
        <p className={standIn} role="alert">
          {keyBindings.problem}
        </p>
      )}
    </div>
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
  const lineNumbers = language === 'md' ? undefined : source.split('\n').map((_, index) => index + 1);
  const prompt = source === '' ? EDITOR_PROMPTS[language] : undefined;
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
        <code>{prompt === undefined ? source : <span className={emptyPrompt}>{prompt}</span>}</code>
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
  minWidth: 'none',
  backgroundColor: 'code.bg',
  overflowAnchor: 'none',
  '&:has(.cm-content:focus-visible, [data-editor-stand-in]:focus-visible)': {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'calc(-1 * {spacing.focusRing.offset})'
  }
});

const standIn = css({
  display: 'flex',
  paddingBlock: 'code',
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
  tabSize: '2',
  '&[data-language=md], &[data-language=bibtex]': {
    minWidth: 'none',
    flex: '1',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere'
  }
});

const emptyPrompt = css({color: 'text.muted'});

/*
 * Hooks.
 */

/** Owns one editor mount, including focus and Vim arrivals while its module is still loading. */
function useMountedCellEditor(
  cell: Parameters<typeof CellEditor>[0]['cell'],
  readSource: () => string,
  links: CellEditorLinks<CellEditorView>,
  keyBindings: Extension | undefined
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<CellEditorView | undefined>(undefined);
  const store = useEditorStore();
  const isLongNotebook = useEditorSelector(checkIsLongNotebook);
  const [isWanted, setIsWanted] = useState(false);
  const arrivals = useRef<StandInArrival>({entry: undefined, typed: []});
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
    keyBindings,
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
      arrivals.current.typed = typed;
      want();
    };
    const onPaste = (event: ClipboardEvent) => {
      event.preventDefault();
      arrivals.current.typed = [
        ...arrivals.current.typed,
        ...splitCharacters(event.clipboardData?.getData('text/plain') ?? '')
      ];
      want();
    };
    const observer = isLongNotebook ? createNearScreenObserver(host.ownerDocument, want) : undefined;
    // Observe the row because WebKit can skip layout of an off-screen row's descendants.
    observer?.observe(host.closest('[data-cell]') ?? host);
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
  return {hostRef, view};
}

/**
 * Requested Vim stays unavailable rather than interpreting commands as text.
 * @sideEffect Loads Vim bindings.
 */
function useEditorKeyBindings(): EditorBindings {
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
              "Vim couldn't load its key bindings. Reload the page or choose Standard keys in Settings to continue."
          });
        }
      }
    );
    return () => {
      load.isCurrent = false;
    };
  }, [keyBindings, vim.bindings]);
  return keyBindings === 'standard' ? STANDARD_BINDINGS : vim;
}

/*
 * Helpers.
 */

function checkIsLongNotebook(state: EditorState): boolean {
  return state.notebook.rows.ids.length > EAGER_EDITOR_CELL_LIMIT;
}

function computeEditorLabel(cellName: string, language: CellEditorLanguage): string {
  switch (language) {
    case 'bibtex':
      return 'Notebook sources';
    case 'html':
      return `HTML shell of cell ${cellName}`;
    case 'css':
      return `CSS shell of cell ${cellName}`;
    default:
      return `Source of cell ${cellName}`;
  }
}

function computeEntrySpan(source: string, entry: VimEntry): {readonly from: number; readonly to: number} {
  const from = entry.edge === 'first' ? 0 : source.lastIndexOf('\n') + 1;
  const newline = source.indexOf('\n', from);
  const end = newline === -1 ? source.length : newline;
  const head = from + Math.min(readEntryColumn(entry, 'character'), end - from);
  return {from: head, to: head};
}
