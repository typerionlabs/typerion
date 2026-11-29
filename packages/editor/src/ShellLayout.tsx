import {useLayoutEffect} from 'react';
import type {ReactNode, Ref} from 'react';

import {restoreSidebarChoice, SIDEBAR_CHROME} from '#/shellScript.ts';
import {css} from '#styled-system/css/index.js';

/** Keeps the sidebar's geometry independent of when its contents load. */
export function ShellLayout({
  sidebar,
  sidebarRef,
  sidebarDefault = 'open',
  children
}: {
  sidebar: ReactNode;
  sidebarRef?: Ref<HTMLElement>;
  sidebarDefault?: 'open' | 'closed';
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    if (document.documentElement.dataset.sidebarDefault !== sidebarDefault) {
      restoreSidebarChoice(SIDEBAR_CHROME.storageKey, sidebarDefault);
    }
  }, [sidebarDefault]);
  return (
    <div className={shell}>
      <div className={sidebarTrack}>
        <nav
          ref={sidebarRef}
          id={SIDEBAR_CHROME.sidebarId}
          className={sidebarStyle}
          aria-label="Your notebooks"
        >
          {sidebar}
        </nav>
      </div>
      <div className={content} suppressHydrationWarning>
        {children}
      </div>
    </div>
  );
}

/*
 * Styles.
 */

const shell = css({sidebar: {display: 'flex', alignItems: 'flex-start'}});
const sidebarTrack = css({
  display: 'contents',
  ':root[data-sidebar-drawer] &': {
    position: 'fixed',
    inset: 'none',
    zIndex: 'earlySheet',
    display: 'flex',
    overflowX: 'auto',
    overflowY: 'hidden',
    overscrollBehaviorX: 'contain',
    scrollbarWidth: 'none',
    scrollSnapType: 'x mandatory',
    _after: {content: '""', flex: 'none', width: 'sheetExit', scrollSnapAlign: 'end'}
  }
});
const sidebarStyle = css({
  display: 'none',
  sidebar: {
    position: 'sticky',
    top: 'none',
    flex: 'none',
    boxSizing: 'border-box',
    width: 'var(--sidebar-width, token(sizes.sidebar))',
    height: 'fullHeight',
    flexDirection: 'column',
    gap: 'sidebar.gap',
    padding: 'sidebar',
    backgroundColor: 'surface',
    borderRightWidth: 'control',
    borderRightStyle: 'solid',
    borderRightColor: 'border'
  },
  _sidebarOpen: {sidebar: {display: 'flex'}},
  ':root[data-sidebar-drawer] &': {
    position: 'static',
    display: 'flex',
    flex: 'none',
    flexDirection: 'column',
    scrollSnapAlign: 'start',
    boxSizing: 'border-box',
    width: 'sheet',
    height: 'fill',
    gap: 'sidebar.gap',
    padding: 'sidebar',
    backgroundColor: 'surface'
  }
});
const content = css({flex: '1', minWidth: 'none'});
