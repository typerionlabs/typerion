import {Button, useIsHydrated} from '@typerionlabs/ui';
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
    <div className={notice} role="alert">
      <div className={noticeText}>
        <p>
          {isAsking
            ? 'Replace your edits with the ones saved elsewhere? Your edits on this page are dropped.'
            : 'This notebook was changed somewhere else since you opened it.'}
        </p>
        {problem !== undefined && <p className={noticeProblem}>{problem}</p>}
      </div>
      <div className={actions}>
        {isAsking ? (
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
        )}
      </div>
    </div>
  );
}

/*
 * Styles.
 */

const notice = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'notice.gap',
  paddingBlock: 'notice.block',
  paddingInline: 'notice.inline',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderLeftWidth: 'errorBar',
  borderLeftColor: 'warning',
  borderRadius: 'notice',
  backgroundColor: 'surface',
  color: 'text'
});

const noticeText = css({flex: '1 1 16rem', fontSize: 'notice'});

const noticeProblem = css({fontSize: 'note', color: 'danger'});

const actions = css({display: 'flex', flexWrap: 'wrap', gap: 'control.gap'});
