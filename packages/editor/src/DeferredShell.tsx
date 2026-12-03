import {
  addGlyph,
  downloadGlyph,
  FileButton,
  NativeButton,
  Skeleton,
  useIntentPreparation
} from '@typerionlabs/ui';
import {Suspense, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ComponentProps, ComponentType, ReactNode} from 'react';

import {NOTEBOOK_FILE_TYPES} from '#/notebookFileTypes.ts';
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
  const shell = useContext(ShellContext);
  if (shell !== undefined) {
    return children;
  }
  return (
    <ReaderShell Sidebar={Sidebar} Script={Script} sidebar={sidebar} prepareHost={prepareHost}>
      {children}
    </ReaderShell>
  );
}

function ReaderShell({
  Sidebar,
  Script,
  sidebar,
  prepareHost,
  children
}: ComponentProps<typeof DeferredShell>) {
  const [target, setTarget] = useState<HTMLElement>();
  const [hasPrepared, setHasPrepared] = useState(prepareHost);
  const [chrome, setChrome] = useState<ShellChrome>();
  const pendingNew = useRef(false);
  const pendingFiles = useRef<readonly File[]>([]);
  const onChromeChange = useCallback(
    (next: ShellChrome) => {
      if (pendingFiles.current.length > 0) {
        const input = Array.from(target?.querySelectorAll<HTMLInputElement>('input[type="file"]') ?? []).at(
          -1
        );
        if (input !== undefined) {
          const transfer = new DataTransfer();
          for (const file of pendingFiles.current) {
            transfer.items.add(file);
          }
          input.files = transfer.files;
          pendingFiles.current = [];
        }
      }
      if (pendingNew.current) {
        pendingNew.current = false;
        const button = Array.from(
          target?.querySelectorAll<HTMLElement>('[data-early-action="new-notebook-sidebar"]') ?? []
        ).at(-1);
        queueMicrotask(() => button?.click());
      }
      setChrome(next);
    },
    [target]
  );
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
        sidebar={
          chrome === undefined
            ? (sidebar ?? (
                <SidebarSkeleton
                  onNew={() => {
                    pendingNew.current = true;
                    prepareSidebar();
                  }}
                  onOpen={files => {
                    pendingFiles.current = files;
                    prepareSidebar();
                  }}
                />
              ))
            : undefined
        }
      >
        {children}
      </ShellLayout>
      {hasPrepared && target !== undefined && (
        <Suspense>
          <Sidebar target={target} onChromeChange={onChromeChange} />
        </Suspense>
      )}
      <Script>{SHELL_SCRIPT}</Script>
    </ShellContext>
  );
}

function SidebarSkeleton({onNew, onOpen}: {onNew: () => void; onOpen: (files: readonly File[]) => void}) {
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
      <div className={actions}>
        <NativeButton
          data-early-action="new-notebook-sidebar"
          variant="quiet"
          glyph={addGlyph}
          onPress={onNew}
        >
          New notebook
        </NativeButton>
        <FileButton
          variant="quiet"
          glyph={downloadGlyph}
          label="Open notebook"
          accept={NOTEBOOK_FILE_TYPES}
          count="one"
          onChange={onOpen}
        />
      </div>
      <section className={notebooksSection} aria-busy="true">
        <h2 className={listHeading} aria-hidden="true" inert>
          <Skeleton fraction="half" />
        </h2>
        <SidebarPendingRows />
      </section>
      <div aria-hidden="true" className={corner}>
        <Skeleton shape="block" height="control.md" className={skeletonFoot} />
      </div>
    </>
  );
}

/*
 * Styles.
 */

const screenReaderOnly = css({srOnly: true});
const skeletonFoot = css({width: 'fill', _pointerCoarse: {height: 'touchTarget'}});
