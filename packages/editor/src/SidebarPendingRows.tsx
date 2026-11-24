import {Skeleton} from '@typerionlabs/ui';

import {row, rows} from '#/sidebarStyles.ts';

/*
 * Constants.
 */

const UNKNOWN_ROW_COUNT = 3;

/*
 * Components.
 */

/** Uses the notebook links' boxes without guessing their text. */
export function SidebarPendingRows({count = UNKNOWN_ROW_COUNT}: {count?: number}) {
  return (
    <ul className={rows} aria-hidden="true" inert data-sidebar-pending>
      {Array.from({length: count}, (_, index) => (
        <li key={index} className={row}>
          <span data-pending-title>
            <Skeleton fraction="threeQuarters" />
          </span>
        </li>
      ))}
    </ul>
  );
}
