import {INLINE_CODE_CLASS} from '@typerionlabs/ui/inline-code';

/*
 * Constants.
 */

/** An imported cell's spelling starts so, and a cell's own name, which holds no colon, never does. */
const IMPORTED_PREFIX = 'typerion:';

/*
 * Components.
 */

/** A cell by its name, or an imported cell by its import spelling, which already says what it is. */
export function BlockerName({blockedBy}: {blockedBy: string | undefined}) {
  if (blockedBy?.startsWith(IMPORTED_PREFIX) === true) {
    return <code className={INLINE_CODE_CLASS}>{blockedBy}</code>;
  }
  return (
    <>
      cell <code className={INLINE_CODE_CLASS}>{blockedBy}</code>
    </>
  );
}
