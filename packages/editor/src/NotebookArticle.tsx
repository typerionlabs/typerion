import {isTextCell} from '@typerionlabs/format/languages';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import {computeCellAnchor} from '@typerionlabs/format/text-targets';
import {computeTextMarkId, computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import type {ReaderImports, RuntimeHost} from '@typerionlabs/runtime';
import {Button, StatusNotice} from '@typerionlabs/ui';
import {INLINE_CODE_CLASS} from '@typerionlabs/ui/inline-code';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {MouseEvent, Ref} from 'react';

import {listReaderProblems} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {holdInPlace, scrollToFragment} from '#/lib/fragmentNavigation.ts';
import {createNearScreenObserver} from '#/lib/nearScreen.ts';
import {RUNTIME_UNREACHABLE_TEXT} from '#/lib/runtimeLoad.ts';
import {ReadCell} from '#/ReadCell.tsx';
import {DEFAULT_READ_PARTS} from '#/readPresentation.ts';
import {useCellRun, useRunValue} from '#/runStore.ts';
import {SourceList} from '#/SourceList.tsx';
import {checkCanFollowTextAnchor} from '#/textAnchors.ts';
import {TextNotes} from '#/TextNotes.tsx';
import type {ShownTemplate} from '#/textTemplate.ts';
import type {
  ArticleCell,
  ArticleProblems,
  ArticleProse,
  LinkedDefinition,
  PreparedTemplate,
  ReaderNoteMark,
  ReaderRuntime
} from '#/types/reader.ts';
import {useEnginePrestart} from '#/useEnginePrestart.ts';
import {css} from '#styled-system/css/index.js';

type CitationOrigin = {
  readonly anchor: HTMLAnchorElement;
  readonly cellId: string;
  readonly occurrence: number;
  readonly surface: 'cell' | 'notes';
};

const NO_PROBLEMS: readonly CellProblem[] = [];

/** An ordered live article. Its host owns the heading, page frame and runtime session. */
export function NotebookArticle({
  cells,
  text,
  problems,
  runtime,
  listRef,
  enginePrestart,
  linkedDefinition
}: {
  readonly cells: readonly ArticleCell[];
  readonly text: ArticleProse;
  readonly problems: ArticleProblems;
  readonly runtime: ReaderRuntime;
  readonly listRef: Ref<HTMLOListElement>;
  readonly enginePrestart?: {
    readonly imports: ReaderImports | undefined;
    readonly onPreload: RuntimeHost['preloadEngine'];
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
  const referenceProblems = listReaderProblems(text.notebook.referenceProblems);
  const admission = useRef({
    runs: runtime.runs,
    runtimeKey: runtime.runtimeKey,
    runId: runtime.runId,
    reached: new Set<string>()
  });
  const reachCell = useEffectEvent(runtime.onReachCell);
  useEnginePrestart('python', root, cells, enginePrestart?.imports, enginePrestart?.onPreload, runtime.runId);
  useEnginePrestart('lua', root, cells, enginePrestart?.imports, enginePrestart?.onPreload, runtime.runId);

  useEffect(() => {
    const article = root.current;
    if (article === null) {
      return;
    }
    // Keep cells a recorded reader saw before its first live run.
    const reachedBeforeRun = readReachedBeforeRun(admission.current, runtime.runs, runtime.runtimeKey);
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
    const reach = (section: Element): void => {
      if (pending.signal.aborted) {
        return;
      }
      const name = section.getAttribute('data-cell');
      const id = section.getAttribute('data-reader-id');
      if (name === null || id === null || owner.reached.has(id)) {
        return;
      }
      owner.reached.add(id);
      if (runtime.runId !== undefined) {
        reachCell(name);
      }
    };
    const observer = createNearScreenObserver(article.ownerDocument, reach);
    for (const section of article.querySelectorAll<HTMLElement>(
      '[data-reader-section]:not([data-reader-hidden="true"])'
    )) {
      const id = section.getAttribute('data-reader-id');
      if (id === null) {
        continue;
      }
      if (reachedBeforeRun?.has(id)) {
        reach(section);
      }
      if (!owner.reached.has(id)) {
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
              This notebook doesn’t define <code className={INLINE_CODE_CLASS}>{shown.name}</code>.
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
      {referenceProblems.length > 0 && (
        <ul className={readingColumn} aria-label="Source problems">
          {referenceProblems.map(problem => (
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

function readReachedBeforeRun(
  previous: Pick<ReaderRuntime, 'runs' | 'runtimeKey' | 'runId'> & {
    readonly reached: ReadonlySet<string>;
  },
  runs: ReaderRuntime['runs'],
  runtimeKey: ReaderRuntime['runtimeKey']
): ReadonlySet<string> | undefined {
  if (previous.runId !== undefined || previous.runs !== runs || previous.runtimeKey !== runtimeKey) {
    return undefined;
  }
  return previous.reached;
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
  scrollToFragment(section);
  const code = section.querySelector<HTMLElement>('[data-marked-line]')?.closest('pre');
  const active = article.ownerDocument.activeElement;
  if (code !== null && code !== undefined && (active === null || active === article.ownerDocument.body)) {
    code.focus({preventScroll: true});
  }
  return holdInPlace(article, section);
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
      <TextNotes
        source={entry.cell.source}
        prepared={prepared}
        output={run.text}
        marks={marks}
        anchorPrefix={entry.id}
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
    if (!isTextCell(entry.cell) || template?.source !== entry.cell.source) {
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
      !isTextCell(entry.cell) ||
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
        Try again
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
