import {Button, Icon, addGlyph, announce, useIsHydrated} from '@typerionlabs/ui';
import {useId, useLayoutEffect, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {useCreationRefusal} from '#/lib/creationRefusal.ts';
import {markFreshNotebook} from '#/lib/freshNotebooks.ts';
import {computeNewNotebook, readLastCellLanguage} from '#/newNotebook.ts';
import type {EditorHost} from '#/types/host.ts';
import type {ListProblem} from '#/types/sidebar.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * Starts a new notebook in the host's store and opens it. A store that can't take one now makes it
 * unavailable, and `creationProblemId` names where that refusal is said.
 */
export function NewNotebookButton({
  placement,
  buttonRef,
  creationProblemId,
  listProblems = []
}: {
  /**
   * A quiet action with its icon atop the sidebar, or a page row's main action, whose problem takes a
   * line of its own under the row.
   */
  placement: 'sidebar' | 'pageRow';
  buttonRef?: RefObject<HTMLButtonElement | null>;
  creationProblemId: string;
  /** What the notebook lists below already say is wrong, so a failure they show isn't drawn twice. */
  listProblems?: readonly ListProblem[];
}) {
  const {host} = useApp();
  const refusal = useCreationRefusal(host.store);
  const problemId = useId();
  const readinessId = `${problemId}-ready`;
  const {error, isStarting, start} = useNotebookCreation(host);
  const shownBelow = listProblems.find(listProblem => listProblem.message === error);
  const descriptionId = computeCreationDescriptionId({
    refusal,
    error,
    shownBelow,
    problemId,
    creationProblemId
  });
  const isHydrated = useIsHydrated();
  const isSidebar = placement === 'sidebar';
  // A failure the list already shows draws nothing new, so the press is answered aloud instead.
  const startAndSpeak = async (): Promise<void> => {
    const failure = await start();
    if (failure !== undefined && listProblems.some(listProblem => listProblem.message === failure)) {
      announce(failure);
    }
  };
  return (
    <>
      <Button
        ref={buttonRef}
        variant={isSidebar ? 'quiet' : 'primary'}
        isPending={isStarting}
        isDisabled={!isHydrated}
        aria-disabled={refusal !== undefined || undefined}
        aria-describedby={isHydrated ? descriptionId : readinessId}
        aria-label={isHydrated ? 'New notebook' : 'New notebook, getting ready…'}
        onPress={() => void startAndSpeak()}
      >
        {isSidebar && <Icon glyph={addGlyph} size="label" />}
        <span className={readinessLabel}>
          <span aria-hidden={!isHydrated}>New notebook</span>
          <span id={readinessId} aria-hidden={isHydrated}>
            Getting ready…
          </span>
        </span>
      </Button>
      {refusal === undefined && error !== undefined && shownBelow === undefined && (
        <p id={problemId} className={problem} data-placement={placement} role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/*
 * Styles.
 */

const problem = css({fontSize: 'hint', color: 'danger', '&[data-placement=pageRow]': {flexBasis: 'fill'}});

const readinessLabel = css({
  display: 'grid',
  '& > span': {gridArea: '1 / 1'},
  '& > [aria-hidden=true]': {visibility: 'hidden'}
});

/*
 * Hooks.
 */

/** @sideEffect Creates in the owning store and navigates only while its route stays current. */
function useNotebookCreation(host: EditorHost) {
  const pathname = host.usePathname();
  const [error, setError] = useState<string | undefined>(undefined);
  const [, setAdmissionCheck] = useState(0);
  const [isStarting, setIsStarting] = useState(false);
  const [owner, setOwner] = useState(() => ({host, store: host.store, pathname}));
  const currentOwner = useRef<typeof owner | undefined>(undefined);
  const starting = useRef(false);
  if (owner.host !== host || owner.store !== host.store || owner.pathname !== pathname) {
    setOwner({host, store: host.store, pathname});
    setIsStarting(false);
    setError(undefined);
  }
  useLayoutEffect(() => {
    currentOwner.current = owner;
    starting.current = false;
    return () => {
      currentOwner.current = undefined;
    };
  }, [owner]);
  /** Resolves to the failure it showed, if any. */
  const start = async (): Promise<string | undefined> => {
    if (starting.current) {
      return undefined;
    }
    setError(undefined);
    try {
      const currentRefusal = owner.store.readCreationRefusal?.();
      if (currentRefusal !== undefined) {
        setAdmissionCheck(value => value + 1);
        return undefined;
      }
      starting.current = true;
      setIsStarting(true);
      const {id} = await owner.store.create(computeNewNotebook(readLastCellLanguage()));
      markFreshNotebook(owner.store, id);
      if (currentOwner.current === owner) {
        owner.host.navigate(owner.host.paths.edit(id));
      }
      return undefined;
    } catch (caught) {
      if (currentOwner.current !== owner) {
        return undefined;
      }
      const failure = caught instanceof Error ? caught.message : String(caught);
      setError(failure);
      return failure;
    } finally {
      if (currentOwner.current === owner) {
        starting.current = false;
        setIsStarting(false);
      }
    }
  };
  return {error, isStarting, start};
}

/*
 * Helpers.
 */

/** Points New notebook at whichever sentence says why it failed or can't start. */
function computeCreationDescriptionId({
  refusal,
  error,
  shownBelow,
  problemId,
  creationProblemId
}: {
  refusal: string | undefined;
  error: string | undefined;
  shownBelow: ListProblem | undefined;
  problemId: string;
  creationProblemId: string;
}): string | undefined {
  if (refusal !== undefined) {
    return creationProblemId;
  }
  if (shownBelow !== undefined) {
    return shownBelow.id;
  }
  if (error !== undefined) {
    return problemId;
  }
  return undefined;
}
