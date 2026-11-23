import {Skeleton, useIntentPreparation} from '@typerionlabs/ui';
import {Suspense, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ComponentType, ReactNode} from 'react';

import {ShellContext} from '#/shellContext.ts';
import {ShellLayout} from '#/ShellLayout.tsx';
import {SHELL_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarPendingRows} from '#/SidebarPendingRows.tsx';
import {actions, brandRow, corner, listHeading, notebooksSection} from '#/sidebarStyles.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {ShellChrome} from '#/types/chrome.ts';
import {css} from '#styled-system/css/index.js';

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

/** Reserves reader geometry while preparing the app host outside the first-load bundle. */
export function DeferredShell({
  Sidebar,
  Script,
  sidebarPreview,
  children
}: {
  Sidebar: ComponentType<DeferredSidebarProps>;
  Script: ComponentType<{children: string}>;
  sidebarPreview?: ReactNode;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLElement>();
  const [hasPrepared, setHasPrepared] = useState(false);
  const [chrome, setChrome] = useState<ShellChrome>();
  const prepareSidebar = (): void => setHasPrepared(true);
  useIntentPreparation(prepareSidebar);
  useEffect(() => {
    const root = document.documentElement;
    const column = window.matchMedia(SIDEBAR_CHROME.columnQuery);
    const observe = (): void => {
      if (
        (column.matches && root.dataset.sidebar === 'open') ||
        root.dataset.sidebarDrawer === SIDEBAR_CHROME.earlyDrawer
      ) {
        setHasPrepared(true);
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
  return (
    <ShellContext
      value={
        chrome ?? {
          isSidebarShown: false,
          isDrawerOpen: false,
          mode: 'column',
          toggleSidebar: prepareSidebar,
          closeDrawer: prepareSidebar,
          prepareSidebar
        }
      }
    >
      <ShellLayout
        sidebarDefault="closed"
        sidebarRef={element => setTarget(element ?? undefined)}
        sidebar={chrome === undefined ? <SidebarSkeleton preview={sidebarPreview} /> : undefined}
      >
        {children}
      </ShellLayout>
      {hasPrepared && target !== undefined && (
        <Suspense>
          <Sidebar target={target} onChromeChange={setChrome} />
        </Suspense>
      )}
      <Script>{SHELL_SCRIPT}</Script>
    </ShellContext>
  );
}

function SidebarSkeleton({preview}: {preview: ReactNode}) {
  const headerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const header = headerRef.current;
    const sidebar = header?.closest('nav');
    return () => {
      if (header?.contains(document.activeElement) && window.matchMedia(SIDEBAR_CHROME.columnQuery).matches) {
        queueMicrotask(() =>
          sidebar?.querySelector<HTMLElement>('[data-sidebar-toggle]')?.focus({preventScroll: true})
        );
      }
    };
  }, []);
  return (
    <>
      <div ref={headerRef} className={brandRow}>
        <Skeleton width="menu" />
        <SidebarToggle placement="sidebar" />
      </div>
      <span role="status" className={screenReaderOnly}>
        Opening sidebar…
      </span>
      <div aria-hidden="true" className={actions}>
        <span data-pending-action>
          <Skeleton fraction="twoThirds" />
        </span>
        <span data-pending-action>
          <Skeleton fraction="half" />
        </span>
      </div>
      {preview ?? (
        <section className={notebooksSection} aria-busy="true">
          <h2 className={listHeading}>
            <Skeleton width="menu" />
          </h2>
          <SidebarPendingRows />
        </section>
      )}
      <div aria-hidden="true" className={corner}>
        <Skeleton shape="block" width="control.md" height="control.md" className={skeletonFoot} />
      </div>
    </>
  );
}

/*
 * Styles.
 */

const screenReaderOnly = css({srOnly: true});
const skeletonFoot = css({_pointerCoarse: {height: 'touchTarget', width: 'touchTarget'}});
