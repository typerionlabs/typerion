import {useIntentPreparation} from '@typerionlabs/ui';
import {Suspense, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ComponentType, ReactNode} from 'react';

import {ShellContext} from '#/shellContext.ts';
import {ShellLayout} from '#/ShellLayout.tsx';
import {SHELL_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';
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
  children
}: {
  Sidebar: ComponentType<DeferredSidebarProps>;
  Script: ComponentType<{children: string}>;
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
        sidebar={chrome === undefined ? <SidebarSkeleton /> : undefined}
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
      <div ref={headerRef} className={skeletonHeader}>
        <span aria-hidden="true" className={skeletonLine} />
        <SidebarToggle placement="sidebar" />
      </div>
      <span role="status" className={screenReaderOnly}>
        Opening sidebar…
      </span>
      <div aria-hidden="true" className={skeletonRows}>
        <span className={skeletonRow} />
        <span className={skeletonRow} />
      </div>
      <div aria-hidden="true" className={skeletonRows}>
        <span className={skeletonLine} />
        <span className={skeletonRow} />
        <span className={skeletonRow} />
        <span className={skeletonRow} />
      </div>
      <div aria-hidden="true" className={skeletonFoot}>
        <span className={skeletonRow} />
      </div>
    </>
  );
}

/*
 * Styles.
 */

const screenReaderOnly = css({srOnly: true});
const skeletonHeader = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'sidebar.gap'
});
const skeletonRows = css({display: 'flex', flexDirection: 'column', gap: 'sidebar.rowGap'});
const skeletonRow = css({
  display: 'block',
  height: 'control.md',
  backgroundColor: 'border',
  borderRadius: 'row'
});
const skeletonLine = css({
  display: 'block',
  width: 'menu',
  height: 'icon',
  backgroundColor: 'border',
  borderRadius: 'row'
});
const skeletonFoot = css({marginTop: 'auto'});
