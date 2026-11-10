import type {UseQueryResult} from '@tanstack/react-query';
import {Sheet} from '@typerionlabs/ui';
import {useEffect} from 'react';

import {SidebarContents} from '#/SidebarContents.tsx';
import type {NotebookSummary} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const DRAWER_LABEL = 'Your notebooks';
const DRAWER_SELECTOR = `[role="dialog"][aria-label="${DRAWER_LABEL}"]`;
const PAGE_TRIGGER_SELECTOR = '[data-page-bar] [data-sidebar-toggle]';

/*
 * Components.
 */

/** Loaded only after a narrow window needs the native swipeable drawer. */
export function SidebarDrawer({
  isOpen,
  onOpenChange,
  onEntered,
  currentId,
  notebooks,
  onRemove
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onEntered: () => void;
  currentId: string | undefined;
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
  onRemove: (id: string) => Promise<void>;
}) {
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    // The bootstrap close button is hidden after handoff, so the page toggle owns return focus.
    const trigger = document.querySelector<HTMLElement>(PAGE_TRIGGER_SELECTOR);
    return () => {
      const active = document.activeElement;
      const hasDrawerFocus =
        active === document.body || (active !== null && active.closest(DRAWER_SELECTOR) !== null);
      if (trigger?.isConnected === true && hasDrawerFocus) {
        trigger.focus({preventScroll: true});
      }
    };
  }, [isOpen]);
  return (
    <Sheet
      side="start"
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      onEntered={onEntered}
      label={{text: DRAWER_LABEL}}
    >
      <nav className={contents} aria-label={DRAWER_LABEL}>
        <SidebarContents placement="drawer" currentId={currentId} notebooks={notebooks} onRemove={onRemove} />
      </nav>
    </Sheet>
  );
}

/*
 * Styles.
 */

const contents = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidebar.gap',
  minHeight: 'none',
  height: 'fill'
});
