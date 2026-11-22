import {Suspense, useEffect, useState} from 'react';
import type {ComponentType, ReactNode} from 'react';

import {ShellContext} from '#/shellContext.ts';
import {ShellLayout} from '#/ShellLayout.tsx';
import {SHELL_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {ShellChrome} from '#/types/chrome.ts';

/*
 * Types.
 */

/** A lazy app host mounts only the sidebar, leaving the reader and its runtime in place. */
export type DeferredSidebarProps = {
  readonly target: HTMLElement;
  readonly onChromeChange: (chrome: ShellChrome) => void;
};

/*
 * Components.
 */

/** Reserves the shell and opener on the server without loading the app host until the sidebar opens. */
export function DeferredShell({
  Sidebar,
  Script,
  children
}: {
  Sidebar: ComponentType<DeferredSidebarProps>;
  Script: ComponentType<{children: string}>;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLElement>();
  const [hasOpened, setHasOpened] = useState(false);
  const [chrome, setChrome] = useState<ShellChrome>();
  useEffect(() => {
    const root = document.documentElement;
    const column = window.matchMedia(SIDEBAR_CHROME.columnQuery);
    const observe = (): void => {
      if (
        (column.matches && root.dataset.sidebar === 'open') ||
        root.dataset.sidebarDrawer === SIDEBAR_CHROME.earlyDrawer
      ) {
        setHasOpened(true);
      }
    };
    observe();
    const observer = new MutationObserver(observe);
    observer.observe(root, {attributes: true, attributeFilter: ['data-sidebar', 'data-sidebar-drawer']});
    column.addEventListener('change', observe);
    return () => {
      observer.disconnect();
      column.removeEventListener('change', observe);
    };
  }, []);
  const requestSidebar = (): void => setHasOpened(true);
  return (
    <ShellContext
      value={
        chrome ?? {
          isSidebarShown: false,
          isDrawerOpen: false,
          mode: 'column',
          toggleSidebar: requestSidebar,
          closeDrawer: requestSidebar
        }
      }
    >
      <ShellLayout
        sidebarRef={element => setTarget(element ?? undefined)}
        sidebar={
          chrome === undefined ? (
            <>
              <SidebarToggle placement="sidebar" />
              {hasOpened && <p role="status">Opening sidebar…</p>}
            </>
          ) : undefined
        }
      >
        {children}
      </ShellLayout>
      {hasOpened && target !== undefined && (
        <Suspense>
          <Sidebar target={target} onChromeChange={setChrome} />
        </Suspense>
      )}
      <Script>{SHELL_SCRIPT}</Script>
    </ShellContext>
  );
}
