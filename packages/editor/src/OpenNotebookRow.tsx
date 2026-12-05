import {useMutation} from '@tanstack/react-query';
import type {UseMutationResult} from '@tanstack/react-query';
import {downloadGlyph, FileButton} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode, RefObject} from 'react';

import {useCreationRefusal} from '#/lib/creationRefusal.ts';
import {chooseHostWords} from '#/lib/hostWords.ts';
import {NewNotebookButton} from '#/NewNotebookButton.tsx';
import {NOTEBOOK_FILE_TYPES} from '#/notebookFileTypes.ts';
import {describeNotANotebook, writeConvertPrompt} from '#/otherNotebook.ts';
import type {OtherNotebook} from '#/otherNotebook.ts';
import {OtherNotebookNote} from '#/OtherNotebookNote.tsx';
import type {EditorHost} from '#/types/host.ts';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Types.
 */

type OpeningOwner = {
  readonly host: EditorHost;
  readonly store: EditorHost['store'];
  readonly pathname: string;
};
type NotebookImport = {readonly file: File; readonly owner: OpeningOwner};
/** A chosen file opens as a draft, or names the tool whose notebook it is, which opens nothing. */
type NotebookOpened =
  | {readonly outcome: 'opened'; readonly id: string}
  | {readonly outcome: 'other'; readonly other: OtherNotebook};
type NotebookImportMutation = UseMutationResult<NotebookOpened, Error, NotebookImport>;
type WritePrompt = NonNullable<NonNullable<EditorHost['slots']>['convertPrompt']>;

class CreationRefused extends Error {}

/** A file that says in its own words what it isn't, with no line to point at. */
class NotANotebook extends Error {}

/*
 * Components.
 */

/** Offers notebook creation, file selection and page-wide notebook drops. */
export function OpenNotebookRow({
  host,
  problemId,
  action
}: {
  host: EditorHost;
  /** The ID of a shared failure or refusal description. */
  problemId?: string;
  /** Another way to start a notebook, alongside the file actions. */
  action?: ReactNode;
}) {
  const state = useNotebookImport(host, problemId);
  return (
    <NotebookDropRow
      action={action}
      choose={state.choose}
      isLeaving={state.isLeaving}
      isRefused={state.refusal !== undefined}
      problemId={state.problemId}
    >
      <NotebookImportFeedback {...state} />
    </NotebookDropRow>
  );
}

/** Opens a picked notebook as a new draft without claiming page drops. */
export function OpenNotebookButton({
  host,
  problemId
}: {
  host: EditorHost;
  /** The ID of a shared failure or refusal description. */
  problemId?: string;
}) {
  const state = useNotebookImport(host, problemId);
  return (
    <div aria-busy={state.isLeaving}>
      <FileButton
        label="Open notebook"
        glyph={downloadGlyph}
        className={openButton}
        variant="quiet"
        accept={NOTEBOOK_FILE_TYPES}
        count="one"
        onChange={state.choose}
        isDisabled={state.isLeaving}
        aria-disabled={state.refusal !== undefined || undefined}
        aria-describedby={state.problem !== undefined ? state.problemId : undefined}
      />
      <NotebookImportFeedback {...state} />
    </div>
  );
}

function NotebookDropRow({
  action,
  choose,
  isLeaving,
  isRefused,
  problemId,
  children
}: {
  action: ReactNode;
  choose: (files: readonly File[]) => void;
  isLeaving: boolean;
  isRefused: boolean;
  problemId: string;
  children: ReactNode;
}) {
  const isDragging = usePageDrop(choose);
  return (
    <div className={cx(openRow, action !== undefined && combinedRow)} aria-busy={isLeaving}>
      <NewNotebookButton creationProblemId={problemId} />
      <FileButton
        label="Open…"
        glyph={downloadGlyph}
        accept={NOTEBOOK_FILE_TYPES}
        count="one"
        onChange={choose}
        isDisabled={isLeaving || isRefused}
      />
      {action === undefined ? (
        <span className={openHint}>or drop a .typerion.md file anywhere on this page.</span>
      ) : (
        <div className={hostAction}>{action}</div>
      )}
      {action !== undefined && (
        <div className={dropGuide} role="status">
          {isDragging && (
            <span className={dropMessage}>or drop a .typerion.md file anywhere on this page.</span>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

function NotebookImportFeedback({
  fileName,
  other,
  isLeaving,
  problemId,
  problem,
  writePrompt
}: {
  fileName: string | undefined;
  other: OtherNotebook | undefined;
  isLeaving: boolean;
  problemId: string;
  problem: string | undefined;
  writePrompt: NonNullable<NonNullable<EditorHost['slots']>['convertPrompt']>;
}) {
  return (
    <>
      {isLeaving && (
        <p className={feedback} role="status">
          Opening {fileName}…
        </p>
      )}
      {problem !== undefined && (
        <p id={problemId} className={feedback} role="alert">
          {problem}
        </p>
      )}
      {other !== undefined && <OtherNotebookNote other={other} writePrompt={writePrompt} />}
    </>
  );
}

/*
 * Styles.
 */

const openButton = css({width: 'fill', justifyContent: 'flex-start'});

/** File-only rows keep their drop hint and stack the pickers on a phone. */
const openRow = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  rowGap: 'openRow.row',
  columnGap: 'openRow.column',
  marginBlockStart: 'openRow.top',
  narrowDown: {flexDirection: 'column', alignItems: 'stretch'}
});

const combinedRow = css({
  narrowDown: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    '& > *': {minWidth: 'none'},
    '& > [role="status"], & > [role="alert"]': {gridColumn: '1 / -1'}
  }
});

const hostAction = css({
  display: 'flex',
  narrowDown: {
    gridColumn: '1 / -1',
    '& > *': {width: 'fill'}
  }
});

/**
 * The hint that a file can be dropped on the page, only where one can be: a touch screen drags no files,
 * so there Open… alone is the way in. Set in CSS, so it never shows and then goes as the page hydrates.
 */
const openHint = css({
  display: 'none',
  fontSize: 'note',
  color: 'text.muted',
  flexBasis: 'fill',
  _dropTarget: {display: 'block'}
});

/** A mounted live region announces file drags without reserving space on the page. */
const dropGuide = css({
  position: 'fixed',
  inset: 'page.gap',
  zIndex: 'dialog',
  pointerEvents: 'none',
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  padding: 'page.gap',
  borderWidth: 'control',
  borderStyle: 'none',
  borderColor: 'accent',
  borderRadius: 'card',
  '&:not(:empty)': {borderStyle: 'dashed'}
});
const dropMessage = css({
  padding: 'cell.inline',
  background: 'surface',
  borderRadius: 'card',
  boxShadow: 'popover',
  fontSize: 'note'
});

/** What opening says, under the row, on a line of its own. */
const feedback = css({flexBasis: 'fill', fontSize: 'note', overflowWrap: 'anywhere'});

/*
 * Hooks.
 */

/**
 * Opens the first file dropped anywhere on the page. A drag of anything but files, such as text, is
 * left to the page.
 * @sideEffect Listens on the window while mounted.
 */
function usePageDrop(choose: (files: readonly File[]) => void): boolean {
  const [isDragging, setIsDragging] = useState(false);
  const depth = useRef(0);
  const onDrop = useEffectEvent((files: readonly File[]) => choose(files.slice(0, 1)));
  useEffect(() => {
    const enter = (event: DragEvent): void => {
      if (event.dataTransfer?.types.includes('Files') === true) {
        depth.current += 1;
        setIsDragging(true);
      }
    };
    const leave = (): void => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) {
        setIsDragging(false);
      }
    };
    const allow = (event: DragEvent): void => {
      if (event.dataTransfer?.types.includes('Files') === true) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }
    };
    const drop = (event: DragEvent): void => {
      depth.current = 0;
      setIsDragging(false);
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) {
        event.preventDefault();
        onDrop(files);
      }
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', allow);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', allow);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return isDragging;
}

/**
 * The chooser and the page's drop share one store-owned import and its current refusal.
 * @sideEffect Reads native file choices, starts imports and resets retired requests.
 */
function useNotebookImport(host: EditorHost, sharedProblemId: string | undefined) {
  const ownProblemId = useId();
  const problemId = sharedProblemId ?? ownProblemId;
  const pathname = host.usePathname();
  const [, setAdmissionCheck] = useState(0);
  const [owner, setOwner] = useState<OpeningOwner>(() => ({host, store: host.store, pathname}));
  if (owner.host !== host || owner.store !== host.store || owner.pathname !== pathname) {
    setOwner({host, store: host.store, pathname});
  }
  // A second choice can arrive before React paints the pending state.
  const isOpening = useRef(false);
  const opening = useNotebookOpening(owner, isOpening);
  const checkCanOpen = (): boolean => {
    const refusal = owner.store.readCreationRefusal?.();
    if (refusal !== undefined) {
      setAdmissionCheck(value => value + 1);
      return false;
    }
    return true;
  };
  const choose = (files: readonly File[]): void => {
    if (isOpening.current) {
      return;
    }
    const [file] = files;
    if (file === undefined) {
      opening.reset();
      return;
    }
    if (!checkCanOpen()) {
      return;
    }
    isOpening.current = true;
    opening.mutate({file, owner});
  };
  const refusal = useCreationRefusal(host.store);
  // Keep the choice unavailable through navigation, not just through the storage write.
  const isLeaving = opening.isPending || opening.data?.outcome === 'opened';
  const problem = computeOpeningProblem(opening, refusal);
  const writePrompt: WritePrompt = (other, origin) =>
    chooseHostWords(host.slots?.convertPrompt?.(other, origin), writeConvertPrompt(other, origin));
  return {
    choose,
    refusal,
    isLeaving,
    problem,
    problemId,
    writePrompt,
    fileName: opening.variables?.file.name,
    other: opening.data?.outcome === 'other' ? opening.data.other : undefined
  };
}

/**
 * Keeps each import and its navigation bound to the route that accepted its file.
 * @sideEffect Creates notebooks and resets retired mutation observers.
 */
function useNotebookOpening(owner: OpeningOwner, openingRef: RefObject<boolean>) {
  const currentOwner = useRef<OpeningOwner | undefined>(undefined);
  const opening = useMutation({
    mutationFn: (request: NotebookImport) => openNotebookFile(request.file, request.owner.store),
    retry: false,
    onSuccess: (opened, request) => {
      if (currentOwner.current !== request.owner) {
        return;
      }
      if (opened.outcome === 'other') {
        openingRef.current = false;
        return;
      }
      return request.owner.host.navigate(request.owner.host.paths.edit(opened.id));
    },
    onError: (_error, request) => {
      if (currentOwner.current === request.owner) {
        openingRef.current = false;
      }
    }
  });
  const {reset: resetOpening} = opening;
  // The owner whose opening is shown. Effects run again for the same owner, as StrictMode does on mount,
  // so only a new owner resets an opening, such as one a file chosen before hydration started.
  const shownOwner = useRef<OpeningOwner | undefined>(undefined);
  useLayoutEffect(() => {
    currentOwner.current = owner;
    if (shownOwner.current !== owner) {
      shownOwner.current = owner;
      openingRef.current = false;
      resetOpening();
    }
    return () => {
      currentOwner.current = undefined;
    };
  }, [owner, resetOpening, openingRef]);
  return opening;
}

/*
 * Helpers.
 */

function computeOpeningProblem(
  opening: NotebookImportMutation,
  refusal: string | undefined
): string | undefined {
  if (refusal !== undefined) {
    return refusal;
  }
  if (!opening.isError || opening.error.cause instanceof CreationRefused) {
    return undefined;
  }
  return opening.error.message;
}

/**
 * Reads a chosen file before creating a fresh draft, so a refused file changes no notebook. Another
 * tool's notebook is named rather than read, so the page can say how to convert it.
 * @sideEffect Reads `file` and creates a draft in `store` when its notebook is valid.
 */
async function openNotebookFile(file: File, store: EditorHost['store']): Promise<NotebookOpened> {
  try {
    return await openAdmittedFile(file, store);
  } catch (caught) {
    if (caught instanceof NotANotebook) {
      throw caught;
    }
    const message = caught instanceof Error ? caught.message : String(caught);
    throw new Error(`Couldn’t open ${file.name}: ${message}`, {cause: caught});
  }
}

/**
 * Checks the store still admits a notebook before and after the read, which can take long enough for
 * its policy to change.
 * @sideEffect Reads `file` and creates a draft in `store` when its notebook is valid.
 */
async function openAdmittedFile(file: File, store: EditorHost['store']): Promise<NotebookOpened> {
  checkAdmitted(store);
  // The format's parser loads only once a file is chosen, so the page that offers one never pays for it.
  const [text, {readNotebookFile, recognizeOtherNotebook}] = await Promise.all([
    file.text(),
    import('@typerionlabs/format')
  ]);
  checkAdmitted(store);
  const kind = recognizeOtherNotebook(file.name, text);
  if (kind !== undefined) {
    return {outcome: 'other', other: {kind, fileName: file.name}};
  }
  const notANotebook = describeNotANotebook(file.name);
  if (notANotebook !== undefined) {
    throw new NotANotebook(notANotebook);
  }
  const read = readNotebookFile(text);
  if (read.notebook === undefined) {
    const [problem] = read.problems;
    throw new Error(`line ${problem.line}: ${problem.message}`);
  }
  const {id} = await store.create(read.notebook);
  return {outcome: 'opened', id};
}

/** @throws `CreationRefused` when the store refuses a new notebook. */
function checkAdmitted(store: EditorHost['store']): void {
  const refusal = store.readCreationRefusal?.();
  if (refusal !== undefined) {
    throw new CreationRefused(refusal);
  }
}
