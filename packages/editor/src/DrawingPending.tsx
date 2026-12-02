import {PendingLabel} from '@typerionlabs/ui';

import {css} from '#styled-system/css/index.js';

/** A quiet wait inside the result's existing reservation, including when scripts are unavailable. */
export function DrawingPending() {
  return (
    <div className={pending} role="status">
      <PendingLabel status="pending">Loading the view…</PendingLabel>
    </div>
  );
}

const pending = css({
  gridArea: '1 / 1',
  alignSelf: 'stretch',
  justifySelf: 'stretch',
  display: 'grid',
  placeItems: 'center',
  paddingInline: 'output',
  fontSize: 'note',
  color: 'text.muted',
  pointerEvents: 'none',
  opacity: 'hidden',
  animation: 'ty-appear token(durations.immediate) linear token(durations.appearDelay) forwards'
});
