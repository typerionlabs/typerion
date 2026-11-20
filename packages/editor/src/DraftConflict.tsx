import {Button, Notice, useIsHydrated} from '@typerionlabs/ui';
import {useState} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * Says that the notebook was saved somewhere else since this page last saved it, and lets the author
 * choose. Keep mine saves this page's text over the other. Take theirs drops this page's text, so it asks
 * first, and Download mine comes before it to keep a copy. An alert rather than a dialog, so it never takes
 * the focus from the author's typing.
 */
export function DraftConflict({
  problem,
  onKeepMine,
  onDownloadMine,
  onTakeTheirs
}: {
  /** Why the last Keep mine didn't land. */
  problem: string | undefined;
  onKeepMine: () => void;
  onDownloadMine: () => void;
  onTakeTheirs: () => void;
}) {
  const [isAsking, setIsAsking] = useState(false);
  // Each choice is a React handler, so they wait for hydration rather than doing nothing before it.
  const isHydrated = useIsHydrated();
  return (
    <Notice
      role="alert"
      actions={
        isAsking ? (
          <>
            <Button isDisabled={!isHydrated} variant="primary" onPress={() => setIsAsking(false)}>
              Keep mine
            </Button>
            <Button isDisabled={!isHydrated} onPress={onTakeTheirs}>
              Replace
            </Button>
          </>
        ) : (
          <>
            <Button isDisabled={!isHydrated} variant="primary" onPress={onKeepMine}>
              Keep mine
            </Button>
            <Button isDisabled={!isHydrated} variant="quiet" onPress={onDownloadMine}>
              Download mine
            </Button>
            <Button isDisabled={!isHydrated} onPress={() => setIsAsking(true)}>
              Take theirs
            </Button>
          </>
        )
      }
    >
      <p>
        {isAsking
          ? "Replace your edits with the ones saved elsewhere? Your edits on this page are dropped, and you can't get them back."
          : 'This notebook was changed somewhere else since you opened it.'}
      </p>
      {problem !== undefined && <p className={noticeProblem}>{problem}</p>}
    </Notice>
  );
}

/*
 * Styles.
 */

const noticeProblem = css({fontSize: 'note', color: 'danger'});
