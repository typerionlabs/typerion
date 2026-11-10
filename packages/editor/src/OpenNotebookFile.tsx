import {useMutation} from '@tanstack/react-query';
import type {UseMutationResult} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {Button, FileField, FileTrigger, useIsHydrated} from '@typerionlabs/ui';
import {useId, useLayoutEffect, useRef} from 'react';

import type {EditorHost} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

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
  // A second choice can arrive before React paints the pending state.
  const isOpening = useRef(false);
  const isMounted = useRef(true);
  useLayoutEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  const opening = useMutation({
    mutationFn: (file: File) => openNotebookFile(file, host.store),
    retry: false,
    onSuccess: ({id}) => {
      if (!isMounted.current) {
        return;
      }
      return host.navigate(host.paths.edit(id));
    },
    onError: () => {
      isOpening.current = false;
    }
  });
  const choose = (files: readonly File[]): void => {
    if (isOpening.current) {
      return;
    }
    const [file] = files;
    if (file === undefined) {
      opening.reset();
      return;
    }
    isOpening.current = true;
    opening.mutate(file);
  };
  // Keep the choice unavailable through navigation, not just through the storage write.
  const isLeaving = opening.isPending || opening.isSuccess;
  if (presentation === 'button') {
    return (
      <div aria-busy={isLeaving}>
        <FileTrigger accept={NOTEBOOK_FILE_TYPES} count="one" onSelect={choose}>
          <Button
            className={openButton}
            variant="quiet"
            isDisabled={!isHydrated || isLeaving}
            isPending={isLeaving}
            aria-describedby={opening.isError ? problemId : undefined}
          >
            Open notebook
          </Button>
        </FileTrigger>
        <OpenNotebookFeedback opening={opening} isLeaving={isLeaving} problemId={problemId} />
      </div>
    );
  }
  return (
    <section aria-labelledby={labelId} aria-describedby={opening.isError ? problemId : undefined}>
      <h2 id={labelId}>Open notebook</h2>
      <p>Choose or drop a .typerion.md file to open a new local draft.</p>
      <div aria-busy={isLeaving}>
        <FileField
          labelId={labelId}
          accept={NOTEBOOK_FILE_TYPES}
          count="one"
          value={opening.variables === undefined ? [] : [opening.variables]}
          onChange={choose}
          isDisabled={isLeaving}
        />
      </div>
      <OpenNotebookFeedback opening={opening} isLeaving={isLeaving} problemId={problemId} />
    </section>
  );
}

function OpenNotebookFeedback({
  opening,
  isLeaving,
  problemId
}: {
  opening: UseMutationResult<{readonly id: string}, Error, File>;
  isLeaving: boolean;
  problemId: string;
}) {
  return (
    <>
      {isLeaving && <p role="status">Opening {opening.variables?.name}…</p>}
      {opening.isError && (
        <p id={problemId} role="alert">
          {opening.error.message}
        </p>
      )}
    </>
  );
}

/*
 * Helpers.
 */

/**
 * Reads a chosen file before creating a fresh draft, so a refused file changes no notebook.
 * @sideEffect Reads `file` and creates a draft in `store` when its notebook is valid.
 */
async function openNotebookFile(file: File, store: EditorHost['store']): Promise<{readonly id: string}> {
  try {
    const read = readNotebookFile(await file.text());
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

/*
 * Styles.
 */

const openButton = css({width: 'fill', justifyContent: 'flex-start'});
