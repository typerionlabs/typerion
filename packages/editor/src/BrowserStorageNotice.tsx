import {Button, Notice} from '@typerionlabs/ui';
import {useState} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const ACKNOWLEDGED_KEY = 'typerion:browser-storage-notice';

// Storage may refuse even the acknowledgment, so this page remembers it too.
const acknowledged = new Set<string>();

/*
 * Components.
 */

/** A local draft's lifetime, before a private window can take its only copy away. */
export function BrowserStorageNotice() {
  const [isDismissed, setIsDismissed] = useState(readIsAcknowledged);
  if (isDismissed) {
    return undefined;
  }
  return (
    <div className={notice} data-browser-storage-notice>
      <Notice
        role="status"
        actions={
          <Button
            size="sm"
            onPress={() => {
              acknowledge();
              setIsDismissed(true);
            }}
          >
            Got it
          </Button>
        }
      >
        <p>
          This notebook stays only in this browser. In a private window, it will not be kept after the window
          closes. Download in the notebook menu keeps a copy.
        </p>
      </Notice>
    </div>
  );
}

/*
 * Styles.
 */

const notice = css({
  paddingInline: 'pageBar.inline',
  paddingBlock: 'pageBar.block',
  maxWidth: 'readableColumn',
  marginInline: 'auto',
  whiteSpace: 'normal',
  color: 'text'
});

/*
 * Helpers.
 */

/** @sideEffect Reads the session's acknowledgment, including when storage is refused. */
function readIsAcknowledged(): boolean {
  if (acknowledged.has(ACKNOWLEDGED_KEY)) {
    return true;
  }
  try {
    return sessionStorage.getItem(ACKNOWLEDGED_KEY) === 'acknowledged';
  } catch {
    return false;
  }
}

/** @sideEffect Remembers the acknowledgment for this tab's session. */
function acknowledge(): void {
  acknowledged.add(ACKNOWLEDGED_KEY);
  try {
    sessionStorage.setItem(ACKNOWLEDGED_KEY, 'acknowledged');
  } catch {
    // The in-memory acknowledgment still prevents repeats while editing.
  }
}
