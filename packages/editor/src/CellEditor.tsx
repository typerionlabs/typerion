import {useEffect, useEffectEvent, useRef, useState} from 'react';

import type {CellEditorLanguage, CellEditorView} from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';
import type {CellLanguageService} from '#/types/language.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** How a cell's editor reaches the notebook around it. */
export type CellEditorLinks = {
  readonly onSourceChange: (source: string) => void;
  readonly onRun: () => void;
  /** Hover, completion and the rest, for a TypeScript cell. The editor reads it once, as it loads. */
  readonly languageService: CellLanguageService | undefined;
  /** The loaded editor, or `undefined` once it's gone, so the notebook can show and edit its text. */
  readonly onViewChange: (view: CellEditorView | undefined) => void;
  /** Coordinates deferred source focus with the notebook. */
  readonly onFocusRequested?: () => void;
  /** Opens a source editor that prose currently leaves unmounted. */
  readonly subscribeToReveals?: (listener: () => void) => () => void;
};

/*
 * Components.
 */

/**
 * A CodeMirror editor for one cell. It owns live code, while Markdown also reports edits to its
 * preview. Its code loads after hydration. The server-rendered stand-in matches its wrapping and
 * gutter, so the swap moves nothing.
 */
export function CellEditor({
  cellName,
  language,
  initialSource,
  readSource,
  problems,
  checkedSource,
  links
}: {
  readonly cellName: string;
  readonly language: CellEditorLanguage;
  /** The source as server-rendered, which the stand-in shows until the editor loads. */
  readonly initialSource: string;
  /** The source when the editor loads, which may hold edits made since the page rendered. */
  readonly readSource: () => string;
  readonly problems: readonly CellProblem[];
  /**
   * The source `problems` were found in. Once the text has moved on, CodeMirror's own underlines, mapped
   * through each edit, stay until the next check lands, rather than ones placed at offsets that moved.
   */
  readonly checkedSource: string | undefined;
  readonly links: CellEditorLinks;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<CellEditorView | undefined>(undefined);
  // CodeMirror calls back through these, so it reaches the latest props without being rebuilt.
  const handleSourceChange = useEffectEvent((source: string) => links.onSourceChange(source));
  const handleRun = useEffectEvent(() => links.onRun());
  const handleViewChange = useEffectEvent((next: CellEditorView | undefined) => links.onViewChange(next));
  // What the editor opens with, read as it loads.
  const readOpening = useEffectEvent(() => ({
    source: readSource(),
    label: computeEditorLabel(cellName, language),
    language,
    languageService: links.languageService
  }));

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      throw new Error('A cell editor rendered without its host element.');
    }
    // An object, so the load can see whether this mount is still current.
    const mount: {isCurrent: boolean; view: CellEditorView | undefined} = {isCurrent: true, view: undefined};
    void import('#/cellEditorView.ts').then(({createCellEditorView}) => {
      if (!mount.isCurrent) {
        return;
      }
      const hasFocus = host.contains(host.ownerDocument.activeElement);
      mount.view = createCellEditorView({
        parent: host,
        ...readOpening(),
        onSourceChange: handleSourceChange,
        onRun: handleRun
      });
      setView(mount.view);
      if (hasFocus) {
        mount.view.focus();
      }
      handleViewChange(mount.view);
    });
    return () => {
      mount.isCurrent = false;
      handleViewChange(undefined);
      mount.view?.destroy();
      setView(undefined);
    };
  }, []);

  useEffect(() => {
    view?.relabel(computeEditorLabel(cellName, language));
  }, [view, cellName, language]);

  const isCurrent = useEffectEvent(() => readSource() === checkedSource);
  useEffect(() => {
    if (view !== undefined && isCurrent()) {
      view.showProblems(problems);
    }
  }, [view, problems]);

  return (
    <div className={editorHost} ref={hostRef}>
      {view === undefined && (
        <EditorStandIn
          source={initialSource}
          label={computeEditorLabel(cellName, language)}
          language={language}
        />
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
      <pre className={standInCode} tabIndex={0} aria-label={label} data-language={language}>
        <code>{source}</code>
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
const editorHost = css({minWidth: 'none', backgroundColor: 'code.bg', overflowAnchor: 'none'});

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

/*
 * Helpers.
 */

function computeEditorLabel(cellName: string, language: CellEditorLanguage): string {
  return language === 'bibtex' ? 'Notebook sources' : `Source of cell ${cellName}`;
}
