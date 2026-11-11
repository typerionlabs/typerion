import {useMutation} from '@tanstack/react-query';
import type {UseMutationResult} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {Button, FileField, FileTrigger, useIsHydrated} from '@typerionlabs/ui';
import {useId, useLayoutEffect, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {useCreationRefusal} from '#/lib/creationRefusal.ts';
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
type NotebookImportMutation = UseMutationResult<{readonly id: string}, Error, NotebookImport>;

class CreationRefused extends Error {}

/*
 * Constants.
 */

const NOTEBOOK_FILE_TYPES = ['.typerion.md'];

/*
 * Components.
 */

/** Opens a picked or dropped notebook as a new draft, leaving existing drafts alone. */
export function OpenNotebookFile({
  host,
  presentation = 'drop',
  problemId: sharedProblemId
}: {
  host: EditorHost;
  presentation?: 'drop' | 'button';
  /** The ID of a shared failure or refusal description. */
  problemId?: string;
}) {
  const labelId = useId();
  const ownProblemId = useId();
  const problemId = sharedProblemId ?? ownProblemId;
  const isHydrated = useIsHydrated();
  const {picker, opening, choose, requestPicker} = useNotebookImport(host);
  const refusal = useCreationRefusal(host.store);
  // Keep the choice unavailable through navigation, not just through the storage write.
  const isLeaving = opening.isPending || opening.isSuccess;
  const problem = computeOpeningProblem(opening, refusal);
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
          Open notebook
        </Button>
        <OpenNotebookFeedback
          opening={opening}
          isLeaving={isLeaving}
          problemId={problemId}
          problem={problem}
        />
      </div>
    );
  }
  return (
    <section aria-labelledby={labelId} aria-describedby={problem !== undefined ? problemId : undefined}>
      <h2 id={labelId}>Open notebook</h2>
      <p>Choose or drop a .typerion.md file to open a new local draft.</p>
      <div aria-busy={isLeaving}>
        <FileField
          labelId={labelId}
          accept={NOTEBOOK_FILE_TYPES}
          count="one"
          value={opening.variables === undefined ? [] : [opening.variables.file]}
          onChange={choose}
          isDisabled={isLeaving || refusal !== undefined}
        />
      </div>
      <OpenNotebookFeedback opening={opening} isLeaving={isLeaving} problemId={problemId} problem={problem} />
    </section>
  );
}

function OpenNotebookFeedback({
  opening,
  isLeaving,
  problemId,
  problem
}: {
  opening: NotebookImportMutation;
  isLeaving: boolean;
  problemId: string;
  problem: string | undefined;
}) {
  return (
    <>
      {isLeaving && <p role="status">Opening {opening.variables?.file.name}…</p>}
      {problem !== undefined && (
        <p id={problemId} role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/*
 * Styles.
 */

const openButton = css({width: 'fill', justifyContent: 'flex-start'});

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
 * The chooser and drop zone share one store-owned import and its current refusal.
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
    onSuccess: ({id}, request) => {
      if (currentOwner.current !== request.owner) {
        return;
      }
      return request.owner.host.navigate(request.owner.host.paths.edit(id));
    },
    onError: (_error, request) => {
      if (currentOwner.current === request.owner) {
        openingRef.current = false;
      }
    }
  });
  const {reset: resetOpening} = opening;
  useLayoutEffect(() => {
    currentOwner.current = owner;
    openingRef.current = false;
    resetOpening();
    return () => {
      currentOwner.current = undefined;
    };
  }, [owner, resetOpening, openingRef]);
  return opening;
}

/**
 * Reads a chosen file before creating a fresh draft, so a refused file changes no notebook.
 * @sideEffect Reads `file` and creates a draft in `store` when its notebook is valid.
 */
async function openNotebookFile(file: File, store: EditorHost['store']): Promise<{readonly id: string}> {
  try {
    const refusal = store.readCreationRefusal?.();
    if (refusal !== undefined) {
      throw new CreationRefused(refusal);
    }
    const text = await file.text();
    const currentRefusal = store.readCreationRefusal?.();
    if (currentRefusal !== undefined) {
      throw new CreationRefused(currentRefusal);
    }
    const read = readNotebookFile(text);
    if (read.notebook === undefined) {
      const [problem] = read.problems;
      throw new Error(`line ${problem.line}: ${problem.message}`);
    }
    return await store.create(read.notebook);
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    throw new Error(`Couldn’t open ${file.name}: ${message}`, {cause: caught});
  }
}
