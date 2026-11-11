import {useMutation} from '@tanstack/react-query';
import type {UseMutationResult} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {Button, FileField, FileTrigger, useIsHydrated} from '@typerionlabs/ui';
import {useId, useLayoutEffect, useRef, useState} from 'react';
import type {RefObject} from 'react';

import type {EditorHost} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type OpeningOwner = {readonly host: EditorHost; readonly pathname: string};
type NotebookImport = {readonly file: File; readonly owner: OpeningOwner};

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
  presentation = 'drop'
}: {
  host: EditorHost;
  presentation?: 'drop' | 'button';
}) {
  const labelId = useId();
  const problemId = useId();
  const isHydrated = useIsHydrated();
  const {picker, creationRefusal, opening, choose, requestPicker} = useNotebookImport(host);
  const knownRefusal = presentation === 'drop' ? host.store.readCreationRefusal?.() : undefined;
  const refusal = creationRefusal ?? knownRefusal;
  // Keep the choice unavailable through navigation, not just through the storage write.
  const isLeaving = opening.isPending || opening.isSuccess;
  const hasProblem = refusal !== undefined || opening.isError;
  if (presentation === 'button') {
    return (
      <div aria-busy={isLeaving}>
        <FileTrigger inputRef={picker} accept={NOTEBOOK_FILE_TYPES} count="one" onSelect={choose} />
        <Button
          className={openButton}
          variant="quiet"
          isDisabled={!isHydrated || isLeaving}
          isPending={isLeaving}
          aria-describedby={hasProblem ? problemId : undefined}
          onPress={requestPicker}
        >
          Open notebook
        </Button>
        <OpenNotebookFeedback
          opening={opening}
          isLeaving={isLeaving}
          problemId={problemId}
          refusal={refusal}
        />
      </div>
    );
  }
  return (
    <section aria-labelledby={labelId} aria-describedby={hasProblem ? problemId : undefined}>
      <h2 id={labelId}>Open notebook</h2>
      <p>Choose or drop a .typerion.md file to open a new local draft.</p>
      <div aria-busy={isLeaving}>
        <FileField
          labelId={labelId}
          accept={NOTEBOOK_FILE_TYPES}
          count="one"
          value={opening.variables === undefined ? [] : [opening.variables.file]}
          onChange={choose}
          isDisabled={isLeaving || knownRefusal !== undefined}
        />
      </div>
      <OpenNotebookFeedback opening={opening} isLeaving={isLeaving} problemId={problemId} refusal={refusal} />
    </section>
  );
}

function OpenNotebookFeedback({
  opening,
  isLeaving,
  problemId,
  refusal
}: {
  opening: UseMutationResult<{readonly id: string}, Error, NotebookImport>;
  isLeaving: boolean;
  problemId: string;
  refusal: string | undefined;
}) {
  const problem = refusal ?? (opening.isError ? opening.error.message : undefined);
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

/**
 * The chooser and drop zone share one store-owned import and its current refusal.
 * @sideEffect Reads native file choices, starts imports and resets retired requests.
 */
function useNotebookImport(host: EditorHost) {
  const pathname = host.usePathname();
  const picker = useRef<HTMLInputElement>(null);
  const [creationRefusal, setCreationRefusal] = useState<string | undefined>(undefined);
  const [owner, setOwner] = useState<OpeningOwner>(() => ({host, pathname}));
  if (owner.host !== host || owner.pathname !== pathname) {
    setOwner({host, pathname});
    setCreationRefusal(undefined);
  }
  // A second choice can arrive before React paints the pending state.
  const isOpening = useRef(false);
  const opening = useNotebookOpening(owner, isOpening);
  const checkCanOpen = (): boolean => {
    const refusal = host.store.readCreationRefusal?.();
    setCreationRefusal(refusal);
    if (refusal !== undefined) {
      opening.reset();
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
      setCreationRefusal(undefined);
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
    if (!checkCanOpen()) {
      return;
    }
    if (picker.current === null) {
      throw new Error('Opening a notebook needs its native file picker.');
    }
    picker.current.click();
  };
  return {picker, creationRefusal, opening, choose, requestPicker};
}

/**
 * Keeps each import and its navigation bound to the route that accepted its file.
 * @sideEffect Creates notebooks and resets retired mutation observers.
 */
function useNotebookOpening(owner: OpeningOwner, openingRef: RefObject<boolean>) {
  const currentOwner = useRef<OpeningOwner | undefined>(undefined);
  const opening = useMutation({
    mutationFn: (request: NotebookImport) => openNotebookFile(request.file, request.owner.host.store),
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
      throw new Error(refusal);
    }
    const text = await file.text();
    const currentRefusal = store.readCreationRefusal?.();
    if (currentRefusal !== undefined) {
      throw new Error(currentRefusal);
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
