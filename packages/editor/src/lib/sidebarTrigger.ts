import {useContext, useRef} from 'react';

import {ShellContext} from '#/shellContext.ts';
import {SIDEBAR_CHROME} from '#/shellScript.ts';

/**
 * Keeps both native sidebar openers on the same expansion and focus contract.
 * @sideEffect Retains the mounted trigger and focuses it before opening a drawer.
 */
export function useSidebarTrigger() {
  const shell = useContext(ShellContext);
  const button = useRef<HTMLButtonElement | undefined>(undefined);
  if (shell === undefined) {
    return undefined;
  }
  const isColumn = shell.mode === 'column';
  const isExpanded = isColumn ? shell.isSidebarShown : shell.isDrawerOpen;
  return {
    shell,
    isExpanded,
    buttonProps: {
      'data-sidebar-toggle': '',
      'aria-controls': isColumn ? SIDEBAR_CHROME.sidebarId : undefined,
      'aria-haspopup': isColumn ? undefined : 'dialog',
      'aria-expanded': isExpanded,
      suppressHydrationWarning: true,
      ref: (element: HTMLButtonElement | null) => {
        button.current = element ?? undefined;
      },
      onPress: () => {
        if (shell.mode === 'drawer') {
          // Safari otherwise leaves focus behind, so the sheet would return it to the wrong control.
          if (button.current === undefined) {
            throw new Error('The sidebar trigger must stay mounted while opening its drawer.');
          }
          button.current.focus({preventScroll: true});
        }
        shell.toggleSidebar();
      }
    }
  } as const;
}
