import {useMutation} from '@tanstack/react-query';
import type {UseMutationResult} from '@tanstack/react-query';
import type {EditorHost} from '@typerionlabs/editor';
import {readNotebookFile} from '@typerionlabs/format';
import {FileField} from '@typerionlabs/ui';
import {useId, useRef} from 'react';

/*
 * Constants.
 */

const NOTEBOOK_FILE_TYPES = ['.typerion.md'];

/*
 * Components.
 */

/** Opens a picked or dropped notebook as a new draft, leaving existing drafts alone. */
export function OpenNotebookFile({host}: {host: EditorHost}) {
  const labelId = useId();
  const problemId = useId();
  // A second choice can arrive before React paints the pending state.
  const isOpening = useRef(false);
  const opening = useMutation({
    mutationFn: (file: File) => openNotebookFile(file, host.store),
    retry: false,
    onSuccess: ({id}) => host.navigate(host.paths.edit(id)),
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
