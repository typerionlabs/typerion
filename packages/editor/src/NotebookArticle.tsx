import type {ReaderImports} from '@typerionlabs/runtime';
import {Button, StatusNotice} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {MouseEvent, Ref} from 'react';

import type {CellProblem} from '#/cellProblems.ts';
import {computeCellAnchor} from '#/lib/cellAnchor.ts';
import {createNearScreenObserver} from '#/lib/nearScreen.ts';
import {RUNTIME_UNREACHABLE_TEXT} from '#/lib/runtimeLoad.ts';
import {ReadCell} from '#/ReadCell.tsx';
import {DEFAULT_READ_PARTS} from '#/readPresentation.ts';
import {useCellRun, useRunValue} from '#/runStore.ts';
import {SourceList} from '#/SourceList.tsx';
import {checkCanFollowTextAnchor, computeTextMarkId, computeTextNoteReferenceId} from '#/textAnchors.ts';
import {TextProse} from '#/TextProse.tsx';
import type {ShownTemplate, TextMarks} from '#/textTemplate.ts';
import type {
  ArticleCell,
  ArticleProblems,
  ArticleProse,
  LinkedDefinition,
  PreparedTemplate,
  ReaderNoteMark,
  ReaderRuntime
} from '#/types/reader.ts';
import {usePythonPrestart} from '#/usePythonPrestart.ts';
import {css} from '#styled-system/css/index.js';

type CitationOrigin = {
  readonly anchor: HTMLAnchorElement;
  readonly cellId: string;
  readonly occurrence: number;
  readonly surface: 'cell' | 'notes';
};

const NO_PROBLEMS: readonly CellProblem[] = [];

/** How long the layout holds still before a linked definition's cell is left to move with the page. */
const SETTLE_MS = 5000;

/** What a reader does to move the page themselves, which ends the hold on a linked definition. */
const READER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** An ordered live article. Its host owns the heading, page frame and runtime session. */
export function NotebookArticle({
  cells,
  text,
  problems,
  runtime,
  listRef,
  pythonPrestart,
  linkedDefinition
}: {
  readonly cells: readonly ArticleCell[];
  readonly text: ArticleProse;
  readonly problems: ArticleProblems;
  readonly runtime: ReaderRuntime;
  readonly listRef: Ref<HTMLOListElement>;
  readonly pythonPrestart?: {
    readonly imports: ReaderImports | undefined;
    readonly onPreload: () => void;
  };
  /** A definition the page's address names, read once, as the article first renders. */
  readonly linkedDefinition?: LinkedDefinition;
}) {
  const root = useRef<HTMLElement>(null);
  // Kept once read, so the mark stays after the host's address drops the name.
  const [shown] = useState(linkedDefinition);
  const announceShown = useEffectEvent((cellAnchor: string | undefined) =>
    linkedDefinition?.onShown?.(cellAnchor)
  );
  const origins = useRef(new Map<string, CitationOrigin>());
  const presentation = computeArticlePresentation(cells, text);
  const admission = useRef({
    runs: runtime.runs,
    runtimeKey: runtime.runtimeKey,
    runId: runtime.runId,
    reached: new Set<string>()
  });
  const reachCell = useEffectEvent(runtime.onReachCell);
  usePythonPrestart(
    root,
    cells,
    pythonPrestart?.imports,
    runtime.runId === undefined ? undefined : pythonPrestart?.onPreload
  );

  useEffect(() => {
    const article = root.current;
    if (article === null || runtime.runId === undefined) {
      return;
    }
    if (
      admission.current.runs !== runtime.runs ||
      admission.current.runtimeKey !== runtime.runtimeKey ||
      admission.current.runId !== runtime.runId
    ) {
      admission.current = {
        runs: runtime.runs,
        runtimeKey: runtime.runtimeKey,
        runId: runtime.runId,
        reached: new Set()
      };
    }
    const owner = admission.current;
    const pending = new AbortController();
    const observer = createNearScreenObserver(article.ownerDocument, section => {
      if (pending.signal.aborted) {
        return;
      }
      const name = section.getAttribute('data-cell');
      const id = section.getAttribute('data-reader-id');
      if (name === null || id === null || owner.reached.has(id)) {
        return;
      }
      owner.reached.add(id);
      reachCell(name);
    });
    for (const section of article.querySelectorAll<HTMLElement>(
      '[data-reader-section]:not([data-reader-hidden="true"])'
    )) {
      const id = section.getAttribute('data-reader-id');
      if (id !== null && !owner.reached.has(id)) {
        observer.observe(section);
      }
    }
    return () => {
      pending.abort();
      observer.disconnect();
    };
  }, [cells, runtime.runs, runtime.runtimeKey, runtime.runId]);

  useEffect(() => {
    if (shown === undefined) {
      return;
    }
    const cellName = shown.place?.cellName;
    const release = revealDefinition(root.current, cellName);
    announceShown(cellName === undefined ? undefined : computeCellAnchor(cellName));
    return release;
  }, [shown]);

  const rememberCitation = (event: MouseEvent<HTMLElement>): void => {
    if (!checkCanFollowTextAnchor(event) || !(event.target instanceof Element)) {
      return;
    }
    const anchor = event.target.closest<HTMLAnchorElement>('a.citation[data-citation-key][data-text-target]');
    const article = root.current;
    if (anchor === null || article === null || !article.contains(anchor)) {
      return;
    }
    const citationKey = anchor.getAttribute('data-citation-key') ?? '';
    const target = resolveCitationTarget(anchor, citationKey, text);
    if (target === undefined) {
      return;
    }
    const origin = resolveCitationOrigin(article, anchor, target);
    if (origin !== undefined) {
      origins.current.set(citationKey, origin);
    }
  };

  const returnToCitation = (number: number): void => {
    const article = root.current;
    if (article === null) {
      return;
    }
    const target = computeTextMarkId('source', number, text.notebook.marks.idPrefix);
    const citationKey = text.notebook.citations.find(citation => citation.number === number)?.source.key;
    const origin = citationKey === undefined ? undefined : origins.current.get(citationKey);
    const citation = findCurrentCitation(article, target, origin) ?? findCitations(article, target)[0];
    citation?.focus({preventScroll: true});
    citation?.scrollIntoView({block: 'nearest'});
  };

  return (
    <article ref={root} className={articleColumn} onClickCapture={rememberCitation}>
      {shown !== undefined && shown.place === undefined && (
        <div className={readingColumn}>
          <StatusNotice>
            <p>
              This notebook doesn’t define <code>{shown.name}</code>.
            </p>
          </StatusNotice>
        </div>
      )}
      <ol ref={listRef} className={cellList} aria-label="Notebook cells">
        {cells.map(entry => (
          <ReadCell
            key={entry.id}
            entry={entry}
            prepared={text.templates.get(entry.id)}
            marks={presentation.marks}
            problems={problems.get(entry.cell.name) ?? NO_PROBLEMS}
            runtime={runtime}
            markedLine={shown?.place?.cellName === entry.cell.name ? shown.place.line : undefined}
          />
        ))}
      </ol>
      {presentation.noteCells.map(({entry, prepared}) => (
        <ArticleNotes
          key={entry.id}
          entry={entry}
          prepared={prepared}
          marks={presentation.marks}
          runtime={runtime}
        />
      ))}
      <ArticleRuntimeProblems runtime={runtime} />
      {text.notebook.referenceProblems.length > 0 && (
        <ul className={readingColumn} aria-label="Source problems">
          {text.notebook.referenceProblems.map(problem => (
            <li key={`${problem.from}:${problem.code}:${problem.message}`} className={errorText}>
              {problem.message}
            </li>
          ))}
        </ul>
      )}
      <SourceList
        citations={text.notebook.citations}
        idPrefix={text.notebook.marks.idPrefix}
        className={readingColumn}
        onBackToCitation={returnToCitation}
      />
    </article>
  );
}

/**
 * Brings a linked definition's cell to the top, focuses its code unless the reader has already moved
 * focus elsewhere, and keeps it there while the page settles. Returns what ends the hold.
 * @sideEffect Scrolls the page and may move focus.
 */
function revealDefinition(article: HTMLElement | null, cellName: string | undefined): () => void {
  if (article === null || cellName === undefined) {
    return holdNothing;
  }
  const section = article.querySelector<HTMLElement>(`[data-cell="${CSS.escape(cellName)}"]`);
  if (section === null) {
    return holdNothing;
  }
  section.scrollIntoView({block: 'start'});
  const code = section.querySelector<HTMLElement>('[data-marked-line]')?.closest('pre');
  const active = article.ownerDocument.activeElement;
  if (code !== null && code !== undefined && (active === null || active === article.ownerDocument.body)) {
    code.focus({preventScroll: true});
  }
  return holdInPlace(article, section);
}

/**
 * Keeps `section` where it stands on screen as cells above it draw and change height, which a browser
 * without scroll anchoring would otherwise let push it away. The hold ends once the reader moves the
 * page, or the article's size holds still for `SETTLE_MS`.
 * @sideEffect Scrolls the page by each shift above the section.
 */
function holdInPlace(article: HTMLElement, section: HTMLElement): () => void {
  const view = article.ownerDocument.defaultView;
  if (view === null) {
    return holdNothing;
  }
  const top = section.getBoundingClientRect().top;
  const moves = new AbortController();
  const settling = {timer: 0};
  const observer = new ResizeObserver(() => {
    const shift = section.getBoundingClientRect().top - top;
    if (shift !== 0) {
      // WebKit sends an options object's scroll to the page's top, so this takes plain offsets.
      view.scrollTo(0, view.scrollY + shift);
    }
    view.clearTimeout(settling.timer);
    settling.timer = view.setTimeout(release, SETTLE_MS);
  });
  function release(): void {
    moves.abort();
    observer.disconnect();
    view?.clearTimeout(settling.timer);
  }
  observer.observe(article);
  for (const move of READER_MOVES) {
    view.addEventListener(move, release, {capture: true, passive: true, signal: moves.signal});
  }
  return release;
}

function holdNothing(): void {}

function ArticleNotes({
  entry,
  prepared,
  marks,
  runtime
}: {
  readonly entry: ArticleCell;
  readonly prepared: PreparedTemplate;
  readonly marks: TextMarks;
  readonly runtime: ReaderRuntime;
}) {
  const run = useCellRun(runtime.runs, entry.cell.name);
  return (
    <div data-reader-notes-owner={entry.id}>
      <TextProse
        source={entry.cell.source}
        prepared={prepared}
        output={run.text}
        marks={marks}
        anchorPrefix={entry.id}
        mode="article"
        parts="notes"
      />
    </div>
  );
}

type ArticleNoteReference = {
  readonly mark: ReaderNoteMark;
  readonly anchorPrefix: string;
};

/** Keep canonical numbers, but expose only notes and backlinks reachable from displayed prose. */
function computeArticlePresentation(cells: readonly ArticleCell[], text: ArticleProse) {
  const canonical = text.notebook.marks;
  const noteIds = new Set<string>();
  const referenceIds = new Set<string>();
  const referencesByNote = indexArticleReferences(cells, text, noteIds, referenceIds);
  expandArticleNotes(referencesByNote, canonical, noteIds, referenceIds);
  const marks: TextMarks = {
    ...canonical,
    notes: new Map([...canonical.notes].filter(([id]) => noteIds.has(id))),
    noteBacklinks: new Map(
      [...noteIds].map(id => [
        id,
        (canonical.noteBacklinks?.get(id) ?? []).filter(reference => referenceIds.has(reference.targetId))
      ])
    )
  };
  return {marks, noteCells: selectArticleNoteCells(cells, text, marks)};
}

function indexArticleReferences(
  cells: readonly ArticleCell[],
  text: ArticleProse,
  noteIds: Set<string>,
  referenceIds: Set<string>
): ReadonlyMap<string, readonly ArticleNoteReference[]> {
  const canonical = text.notebook.marks;
  const referencesByNote = new Map<string, ArticleNoteReference[]>();
  for (const entry of cells) {
    const template = text.templates.get(entry.id);
    if (entry.cell.language !== 'md' || template?.source !== entry.cell.source) {
      continue;
    }
    indexCellReferences(entry, template, canonical, referencesByNote, noteIds, referenceIds);
  }
  return referencesByNote;
}

/**
 * @sideEffect Indexes this cell's visible and note-owned references.
 */
function indexCellReferences(
  entry: ArticleCell,
  template: ShownTemplate,
  canonical: TextMarks,
  referencesByNote: Map<string, ArticleNoteReference[]>,
  noteIds: Set<string>,
  referenceIds: Set<string>
): void {
  const showsOutput = (entry.cell.read ?? DEFAULT_READ_PARTS).includes('output');
  for (const mark of template.marks) {
    if (mark.kind !== 'note-reference') {
      continue;
    }
    if (mark.withinNote !== undefined) {
      indexOwnedNoteReference(mark, entry.id, template, canonical, referencesByNote);
      continue;
    }
    if (showsOutput) {
      includeArticleNoteReference(mark, entry.id, canonical, noteIds, referenceIds);
    }
  }
}

function indexOwnedNoteReference(
  mark: ArticleNoteReference['mark'],
  anchorPrefix: string,
  template: ShownTemplate,
  canonical: TextMarks,
  referencesByNote: Map<string, ArticleNoteReference[]>
): void {
  const note = mark.withinNote === undefined ? undefined : template.notes[mark.withinNote];
  const owner = note === undefined ? undefined : canonical.noteOwners?.get(note.id);
  if (
    note === undefined ||
    owner?.anchorPrefix !== anchorPrefix ||
    owner.definitionIndex !== mark.withinNote
  ) {
    return;
  }
  const references = referencesByNote.get(note.id);
  const reference = {mark, anchorPrefix};
  if (references === undefined) {
    referencesByNote.set(note.id, [reference]);
    return;
  }
  references.push(reference);
}

function includeArticleNoteReference(
  mark: ArticleNoteReference['mark'],
  anchorPrefix: string,
  canonical: TextMarks,
  noteIds: Set<string>,
  referenceIds: Set<string>
): void {
  const number = canonical.notes.get(mark.id);
  if (number === undefined) {
    return;
  }
  noteIds.add(mark.id);
  referenceIds.add(computeTextNoteReferenceId(anchorPrefix, number, mark.occurrence, canonical.idPrefix));
}

function expandArticleNotes(
  referencesByNote: ReadonlyMap<string, readonly ArticleNoteReference[]>,
  canonical: TextMarks,
  noteIds: Set<string>,
  referenceIds: Set<string>
): void {
  // Set iteration also visits newly discovered notes, including cross-cell chains and cycles.
  for (const noteId of noteIds) {
    const references = referencesByNote.get(noteId);
    if (references === undefined) {
      continue;
    }
    for (const {mark, anchorPrefix} of references) {
      includeArticleNoteReference(mark, anchorPrefix, canonical, noteIds, referenceIds);
    }
  }
}

function selectArticleNoteCells(cells: readonly ArticleCell[], text: ArticleProse, marks: TextMarks) {
  return cells.flatMap(entry => {
    const prepared = text.templates.get(entry.id);
    if (
      entry.cell.language !== 'md' ||
      (entry.cell.read ?? DEFAULT_READ_PARTS).includes('output') ||
      prepared?.source !== entry.cell.source
    ) {
      return [];
    }
    const ownsShownNote = prepared.notes.some((note, definitionIndex) => {
      const owner = marks.noteOwners?.get(note.id);
      return (
        marks.notes.has(note.id) &&
        owner?.anchorPrefix === entry.id &&
        owner.definitionIndex === definitionIndex
      );
    });
    return ownsShownNote ? [{entry, prepared}] : [];
  });
}

function ArticleRuntimeProblems({runtime}: {readonly runtime: ReaderRuntime}) {
  const uncaught = useRunValue(runtime.runs, run => run.uncaught);
  const hasFailed = useRunValue(runtime.runs, run => {
    for (const cell of run.cells.values()) {
      if (cell.status === 'failed') {
        return true;
      }
    }
    return false;
  });
  const isUnreachable = useRunValue(runtime.runs, run => run.load === 'unreachable');
  if (uncaught === undefined && !hasFailed && !isUnreachable) {
    return undefined;
  }
  return (
    <div className={runtimeProblems}>
      {isUnreachable && <p role="status">{RUNTIME_UNREACHABLE_TEXT}</p>}
      {uncaught !== undefined && (
        <div role="status">
          <p>This page hit a problem outside a cell. Parts of it may not be up to date.</p>
          <pre className={errorText}>{uncaught}</pre>
        </div>
      )}
      <Button size="sm" onPress={runtime.onRetry}>
        Retry runtime
      </Button>
    </div>
  );
}

function resolveCitationTarget(
  anchor: HTMLAnchorElement,
  citationKey: string,
  text: ArticleProse
): string | undefined {
  const number = text.notebook.marks.citations.get(citationKey);
  if (number === undefined) {
    return undefined;
  }
  const target = computeTextMarkId('source', number, text.notebook.marks.idPrefix);
  return anchor.getAttribute('data-text-target') === target ? target : undefined;
}

function resolveCitationOrigin(
  article: HTMLElement,
  anchor: HTMLAnchorElement,
  target: string
): CitationOrigin | undefined {
  const list = article.firstElementChild;
  for (let cell: HTMLElement | null = anchor; cell !== null && cell !== article; cell = cell.parentElement) {
    const isNoteOwner = cell.hasAttribute('data-reader-notes-owner');
    if (!isNoteOwner && cell.parentElement !== list) {
      continue;
    }
    const cellId = cell.getAttribute(isNoteOwner ? 'data-reader-notes-owner' : 'data-reader-id');
    if (cellId === null) {
      return undefined;
    }
    const occurrence = findCitations(cell, target).indexOf(anchor);
    return {anchor, cellId, occurrence, surface: isNoteOwner ? 'notes' : 'cell'};
  }
  return undefined;
}

function findCurrentCitation(
  article: HTMLElement,
  target: string,
  origin: CitationOrigin | undefined
): HTMLAnchorElement | undefined {
  if (origin === undefined) {
    return undefined;
  }
  const currentCell = article.querySelector<HTMLElement>(
    origin.surface === 'notes'
      ? `:scope > [data-reader-notes-owner="${CSS.escape(origin.cellId)}"]`
      : `:scope > ol > li[data-reader-id="${CSS.escape(origin.cellId)}"]`
  );
  if (article.contains(origin.anchor) && origin.anchor.getAttribute('data-text-target') === target) {
    return origin.anchor;
  }
  return currentCell === null ? undefined : findCitations(currentCell, target)[origin.occurrence];
}

function findCitations(root: HTMLElement, target: string): HTMLAnchorElement[] {
  return [...root.querySelectorAll<HTMLAnchorElement>('a.citation[data-text-target]')].filter(
    anchor => anchor.getAttribute('data-text-target') === target
  );
}

const articleColumn = css({
  position: 'relative',
  containerName: 'article',
  containerType: 'inline-size',
  display: 'flex',
  flexDirection: 'column',
  gap: 'notebook',
  minWidth: 'none',
  '& [data-text-prose] :is(h1, h2, h3, h4, h5, h6)': {
    marginBlockStart: 'reader.headingBefore',
    marginBlockEnd: 'reader.headingAfter'
  },
  // The heading owns this gap, independent of the following block's prose margin.
  '& [data-text-prose] :is(h1, h2, h3, h4, h5, h6) + :where(p, ul, ol, pre, blockquote, table, .diagram)': {
    marginBlockStart: 'none'
  }
});
const cellList = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'page.top',
  listStyleType: 'none',
  margin: 'none',
  padding: 'none',
  minWidth: 'none'
});
const readingColumn = css({
  width: 'fill',
  maxWidth: 'readableColumn',
  marginInline: 'auto',
  paddingInline: 'output'
});
const runtimeProblems = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 'output.gap',
  paddingInline: 'output'
});
const errorText = css({
  fontFamily: 'code',
  fontSize: 'log',
  color: 'danger',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere'
});
