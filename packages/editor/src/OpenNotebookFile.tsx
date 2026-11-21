import {useMutation} from '@tanstack/react-query';
import type {UseMutationResult} from '@tanstack/react-query';
import {Button, downloadGlyph, FileField, FileTrigger, Icon, useIsHydrated} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode, RefObject} from 'react';

import {useCreationRefusal} from '#/lib/creationRefusal.ts';
import {chooseHostWords} from '#/lib/hostWords.ts';
import {NewNotebookButton} from '#/NewNotebookButton.tsx';
import {describeNotANotebook, writeConvertPrompt} from '#/otherNotebook.ts';
import type {OtherNotebook} from '#/otherNotebook.ts';
import {OtherNotebookNote} from '#/OtherNotebookNote.tsx';
import type {EditorHost} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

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
 * Constants.
 */

/** Typerion's notebooks, and Jupyter's and marimo's, which the page says how to convert. */
const NOTEBOOK_FILE_TYPES = ['.typerion.md', '.ipynb', '.py'];

/*
 * Components.
 */

/** Opens a picked or dropped notebook as a new draft, leaving existing drafts alone. */
export function OpenNotebookFile({
  host,
  presentation = 'row',
  problemId: sharedProblemId
}: {
  host: EditorHost;
  presentation?: 'row' | 'button';
  /** The ID of a shared failure or refusal description. */
  problemId?: string;
}) {
  const ownProblemId = useId();
  const problemId = sharedProblemId ?? ownProblemId;
  const isHydrated = useIsHydrated();
  const {picker, opening, choose, requestPicker} = useNotebookImport(host);
  const refusal = useCreationRefusal(host.store);
  // Keep the choice unavailable through navigation, not just through the storage write.
  const isLeaving = opening.isPending || opening.data?.outcome === 'opened';
  const problem = computeOpeningProblem(opening, refusal);
  const writePrompt: WritePrompt = (other, origin) =>
    chooseHostWords(host.slots?.convertPrompt?.(other, origin), writeConvertPrompt(other, origin));
  if (presentation === 'button') {
    return (
      <div aria-busy={isLeaving}>
        <FileTrigger inputRef={picker} accept={NOTEBOOK_FILE_TYPES} count="one" onSelect={choose} />
        <Button
          className={openButton}
          variant="quiet"
          isDisabled={!isHydrated || isLeaving}
          aria-disabled={refusal !== undefined || undefined}
          isPending={isLeaving}
          aria-describedby={problem !== undefined ? problemId : undefined}
          onPress={requestPicker}
        >
          <Icon glyph={downloadGlyph} size="label" />
          Open notebook
        </Button>
        <OpenNotebookFeedback
          opening={opening}
          isLeaving={isLeaving}
          problemId={problemId}
          problem={problem}
          writePrompt={writePrompt}
        />
      </div>
    );
  }
  return (
    <OpenNotebookRow
      choose={choose}
      isLeaving={isLeaving}
      isRefused={refusal !== undefined}
      problemId={problemId}
    >
      <OpenNotebookFeedback
        opening={opening}
        isLeaving={isLeaving}
        problemId={problemId}
        problem={problem}
        writePrompt={writePrompt}
      />
    </OpenNotebookRow>
  );
}

/**
 * New notebook, Open… and the hint, with the whole page as the place to drop a notebook file, as long as
 * the row is on it.
 */
function OpenNotebookRow({
  choose,
  isLeaving,
  isRefused,
  problemId,
  children
}: {
  choose: (files: readonly File[]) => void;
  isLeaving: boolean;
  isRefused: boolean;
  problemId: string;
  children: ReactNode;
}) {
  usePageDrop(choose);
  return (
    <div className={openRow} aria-busy={isLeaving}>
      <NewNotebookButton placement="pageRow" creationProblemId={problemId} />
      <FileField
        presentation="button"
        label="Open…"
        accept={NOTEBOOK_FILE_TYPES}
        count="one"
        value={[]}
        onChange={choose}
        isDisabled={isLeaving || isRefused}
      />
      <span className={openHint}>or drop a .typerion.md file anywhere on this page.</span>
      {children}
    </div>
  );
}

function OpenNotebookFeedback({
  opening,
  isLeaving,
  problemId,
  problem,
  writePrompt
}: {
  opening: NotebookImportMutation;
  isLeaving: boolean;
  problemId: string;
  problem: string | undefined;
  writePrompt: WritePrompt;
}) {
  return (
    <>
      {isLeaving && (
        <p className={feedback} role="status">
          Opening {opening.variables?.file.name}…
        </p>
      )}
      {problem !== undefined && (
        <p id={problemId} className={feedback} role="alert">
          {problem}
        </p>
      )}
      {opening.data?.outcome === 'other' && (
        <OtherNotebookNote other={opening.data.other} writePrompt={writePrompt} />
      )}
    </>
  );
}

/*
 * Styles.
 */

const openButton = css({width: 'fill', justifyContent: 'flex-start'});

/** New notebook and Open…, side by side with the hint after them, and on a phone stacked full width. */
const openRow = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  rowGap: 'openRow.row',
  columnGap: 'openRow.column',
  marginBlockStart: 'openRow.top',
  narrowDown: {flexDirection: 'column', alignItems: 'stretch'}
});

/**
 * The hint that a file can be dropped on the page, only where one can be: a touch screen drags no files,
 * so there Open… alone is the way in. Set in CSS, so it never shows and then goes as the page hydrates.
 */
const openHint = css({
  display: 'none',
  fontSize: 'note',
  color: 'text.muted',
  _dropTarget: {display: 'inline'}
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
function usePageDrop(choose: (files: readonly File[]) => void): void {
  const onDrop = useEffectEvent((files: readonly File[]) => choose(files.slice(0, 1)));
  useEffect(() => {
    const allow = (event: DragEvent): void => {
      if (event.dataTransfer?.types.includes('Files') === true) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }
    };
    const drop = (event: DragEvent): void => {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) {
        event.preventDefault();
        onDrop(files);
      }
    };
    window.addEventListener('dragover', allow);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', allow);
      window.removeEventListener('drop', drop);
    };
  }, []);
}

/**
 * The chooser and the page's drop share one store-owned import and its current refusal.
 * @sideEffect Reads native file choices, starts imports and resets retired requests.
 */
function useNotebookImport(host: EditorHost) {
  const pathname = host.usePathname();
  const picker = useRef<HTMLInputElement>(null);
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
  const requestPicker = (): void => {
    if (isOpening.current) {
      return;
    }
    if (!checkCanOpen()) {
      return;
    }
    if (picker.current === null) {
      throw new Error('Opening a notebook needs its native file picker.');
    }
    picker.current.click();
  };
  return {picker, opening, choose, requestPicker};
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
