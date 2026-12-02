import {Skeleton, useIntentPreparation} from '@typerionlabs/ui';
import {Suspense, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ComponentType, ReactNode} from 'react';

import {ShellContext} from '#/shellContext.ts';
import {ShellLayout} from '#/ShellLayout.tsx';
import {SHELL_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarBrand} from '#/SidebarBrand.tsx';
import {SidebarColumnToggle} from '#/SidebarColumnToggle.tsx';
import {SidebarPendingRows} from '#/SidebarPendingRows.tsx';
import {actions, brandRow, corner, listHeading, notebooksSection} from '#/sidebarStyles.ts';
import type {ShellChrome} from '#/types/chrome.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** A lazy app host mounts only the sidebar, leaving the reader and its runtime in place. */
export type DeferredSidebarProps = {
  /** An absent target renders inline so a server can paint the same sidebar without a portal. */
  readonly target: HTMLElement | undefined;
  readonly onChromeChange: (chrome: ShellChrome) => void;
};

/*
 * Components.
 */

/** Reserves reader geometry while preparing the app host outside the first-load bundle. */
export function DeferredShell({
  Sidebar,
  Script,
  sidebar,
  prepareHost = false,
  children
}: {
  Sidebar: ComponentType<DeferredSidebarProps>;
  Script: ComponentType<{children: string}>;
  /** Request-rendered contents retained until the live sidebar takes over. */
  sidebar?: ReactNode;
  /** An app-owned dialog still needs its host when the reader's sidebar stays closed. */
  prepareHost?: boolean;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLElement>();
  const [hasPrepared, setHasPrepared] = useState(prepareHost);
  const [chrome, setChrome] = useState<ShellChrome>();
  const prepareSidebar = (): void => setHasPrepared(true);
  useIntentPreparation(prepareSidebar);
  if (prepareHost && !hasPrepared) {
    setHasPrepared(true);
  }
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
        sidebar={chrome === undefined ? (sidebar ?? <SidebarSkeleton />) : undefined}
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

function SidebarSkeleton() {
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
        <SidebarColumnToggle />
        <SidebarBrand />
      </div>
      <span role="status" className={screenReaderOnly}>
        Opening sidebar…
      </span>
      <div aria-hidden="true" inert className={actions}>
        <span data-pending-action>
          <Skeleton fraction="twoThirds" />
        </span>
        <span data-pending-action>
          <Skeleton fraction="half" />
        </span>
      </div>
      <section className={notebooksSection} aria-busy="true">
        <h2 className={listHeading} aria-hidden="true" inert>
          <Skeleton fraction="half" />
        </h2>
        <SidebarPendingRows />
      </section>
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
