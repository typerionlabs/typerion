import {addGlyph, NativeButton} from '@typerionlabs/ui';
import {useId} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {useCreationRefusal} from '#/lib/creationRefusal.ts';
import {computeCreationDescriptionId, creationProblem, useNotebookCreation} from '#/notebookCreation.ts';

/** Starts a notebook as the page's main action, with its failure on a line beneath the action row. */
export function NewNotebookButton({creationProblemId}: {creationProblemId: string}) {
  const {host} = useApp();
  const refusal = useCreationRefusal(host.store);
  const problemId = useId();
  const {error, start, isStarting} = useNotebookCreation(host);
  const descriptionId = computeCreationDescriptionId({
    refusal,
    error,
    shownBelow: undefined,
    problemId,
    creationProblemId
  });
  return (
    <>
      <NativeButton
        data-early-action="new-notebook-pageRow"
        variant="primary"
        glyph={addGlyph}
        isDisabled={isStarting}
        aria-disabled={refusal !== undefined || undefined}
        aria-describedby={descriptionId}
        onPress={event => void start(event)}
      >
        New notebook
      </NativeButton>
      {refusal === undefined && error !== undefined && (
        <p id={problemId} className={creationProblem} data-placement="pageRow" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
