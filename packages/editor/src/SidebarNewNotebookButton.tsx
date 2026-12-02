import {NativeButton, addGlyph, announce} from '@typerionlabs/ui';
import {useId} from 'react';
import type {RefObject} from 'react';
import type {MouseEvent} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {useCreationRefusal} from '#/lib/creationRefusal.ts';
import {computeCreationDescriptionId, creationProblem, useNotebookCreation} from '#/notebookCreation.ts';
import type {ListProblem} from '#/types/sidebar.ts';

/** Starts a notebook beside its lists, reusing their failure descriptions instead of drawing duplicates. */
export function SidebarNewNotebookButton({
  buttonRef,
  creationProblemId,
  listProblems = []
}: {
  buttonRef?: RefObject<HTMLButtonElement | null>;
  creationProblemId: string;
  /** What the notebook lists below already say is wrong, so a failure they show isn't drawn twice. */
  listProblems?: readonly ListProblem[];
}) {
  const {host} = useApp();
  const refusal = useCreationRefusal(host.store);
  const problemId = useId();
  const {error, start, isStarting} = useNotebookCreation(host);
  const shownBelow = listProblems.find(listProblem => listProblem.message === error);
  const descriptionId = computeCreationDescriptionId({
    refusal,
    error,
    shownBelow,
    problemId,
    creationProblemId
  });
  // A failure the list already shows draws nothing new, so the press is answered aloud instead.
  const startAndSpeak = async (event: MouseEvent<HTMLButtonElement>): Promise<void> => {
    const failure = await start(event);
    if (failure !== undefined && listProblems.some(listProblem => listProblem.message === failure)) {
      announce(failure);
    }
  };
  return (
    <>
      <NativeButton
        ref={buttonRef}
        data-early-action="new-notebook-sidebar"
        variant="quiet"
        isDisabled={isStarting}
        aria-disabled={refusal !== undefined || undefined}
        aria-describedby={descriptionId}
        glyph={addGlyph}
        onPress={event => void startAndSpeak(event)}
      >
        New notebook
      </NativeButton>
      {refusal === undefined && error !== undefined && shownBelow === undefined && (
        <p id={problemId} className={creationProblem} data-placement="sidebar" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
