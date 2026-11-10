import type {Store} from '@reduxjs/toolkit';
import {useHotkey} from '@tanstack/react-hotkeys';
import {useQuery} from '@tanstack/react-query';
import type {UseQueryResult} from '@tanstack/react-query';
import {lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {ShellContext} from '#/shellContext.ts';
import {SHELL_SCRIPT, SIDEBAR_CHROME, SIDEBAR_HOTKEY} from '#/shellScript.ts';
import {SidebarContents} from '#/SidebarContents.tsx';
import {useAppDispatch, useAppSelector, useAppStore} from '#/state/app.ts';
import type {AppState} from '#/state/app.ts';
import {
  drawerClosed,
  drawerOpened,
  selectHasDrawer,
  selectIsDrawerOpen,
  selectIsSidebarShown,
  selectShellMode,
  shellConnected,
  shellViewportChanged,
  sidebarToggled
} from '#/state/chrome.ts';
import type {EditorHost, NotebookStore, NotebookSummary} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const NOTEBOOKS_QUERY_KEY = ['notebooks'] as const;
const SidebarDrawer = lazy(() =>
  import('#/SidebarDrawer.tsx').then(module => ({default: module.SidebarDrawer}))
);

/*
 * Components.
 */

/** The notebooks column or phone drawer around a page whose `PageFrame` owns its main landmark. */
export function AppShell({currentId, children}: {currentId: string | undefined; children: ReactNode}) {
  const {host} = useApp();
  const store = useAppStore();
  const dispatch = useAppDispatch();
  const notebooks = useNotebooks(host.store);
  const removeNotebook = useNotebookRemoval(host, currentId, notebooks);
  const isSidebarShown = useAppSelector(selectIsSidebarShown);
  const isDrawerOpen = useAppSelector(selectIsDrawerOpen);
  const hasDrawer = useAppSelector(selectHasDrawer);
  const mode = useAppSelector(selectShellMode);
  const previousId = useRef(currentId);
  const Script = host.Script;

  useEffect(() => {
    if (previousId.current !== currentId) {
      previousId.current = currentId;
      dispatch(drawerClosed());
    }
  }, [currentId, dispatch]);
  useEffect(() => connectShell(store, window), [store]);

  const closeDrawer = (): void => {
    dispatch(drawerClosed());
  };
  const toggleSidebar = (): void => {
    const current = store.getState().chrome;
    if (current.mode === 'column') {
      dispatch(sidebarToggled());
      return;
    }
    dispatch(current.isDrawerOpen ? drawerClosed() : drawerOpened());
  };
  useHotkey(SIDEBAR_HOTKEY, toggleSidebar);

  return (
    <ShellContext value={{isSidebarShown, isDrawerOpen, mode, toggleSidebar, closeDrawer}}>
      <div className={shell}>
        <div className={sidebarTrack}>
          <nav id={SIDEBAR_CHROME.sidebarId} className={sidebar} aria-label="Your notebooks">
            <SidebarContents
              placement="sidebar"
              currentId={currentId}
              notebooks={notebooks}
              onRemove={removeNotebook}
            />
          </nav>
        </div>
        <div className={content} suppressHydrationWarning>
          {children}
        </div>
      </div>
      {hasDrawer && (
        <Suspense>
          <SidebarDrawer
            key={currentId}
            isOpen={isDrawerOpen}
            onOpenChange={isOpen => dispatch(isOpen ? drawerOpened() : drawerClosed())}
            onEntered={() => retireEarlyDrawer(document)}
            currentId={currentId}
            notebooks={notebooks}
            onRemove={removeNotebook}
          />
        </Suspense>
      )}
      <Script>{SHELL_SCRIPT}</Script>
    </ShellContext>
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
const sidebar = css({
  display: 'none',
  sidebar: {
    position: 'sticky',
    top: 'none',
    flex: 'none',
    boxSizing: 'border-box',
    width: 'sidebar',
    height: 'fullHeight',
    flexDirection: 'column',
    gap: 'sidebar.gap',
    padding: 'sidebar',
    backgroundColor: 'surface',
    borderRightWidth: 'control',
    borderRightStyle: 'solid',
    borderRightColor: 'border'
  },
  ':root[data-sidebar="open"] &': {sidebar: {display: 'flex'}},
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

/*
 * Helpers.
 */
/** @sideEffect Subscribes a store-owned query to notebook changes. */
function useNotebooks(store: NotebookStore) {
  const listId = useId();
  const [owner, setOwner] = useState(() => ({store, revision: 0}));
  if (owner.store !== store) {
    setOwner({store, revision: owner.revision + 1});
  }
  const queryKey = [...NOTEBOOKS_QUERY_KEY, listId, owner.revision];
  const notebooks = useQuery({queryKey, queryFn: owner.store.list});
  const {refetch} = notebooks;
  useEffect(() => owner.store.subscribe(() => void refetch()), [owner, refetch]);
  return notebooks;
}

/**
 * A drawer can retire while its accepted removal still needs to leave the current notebook.
 * @sideEffect Removes notebooks and navigates only their still-current shell home.
 */
function useNotebookRemoval(
  host: EditorHost,
  currentId: string | undefined,
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>
): (id: string) => Promise<void> {
  const {drafts} = useApp();
  const owner = useRef<{currentId: string | undefined} | undefined>(undefined);
  useLayoutEffect(() => {
    owner.current = {currentId: undefined};
    return () => {
      owner.current = undefined;
    };
  }, [host]);
  useLayoutEffect(() => {
    if (owner.current !== undefined) {
      owner.current.currentId = currentId;
    }
  }, [host, currentId]);
  return async id => {
    const current = owner.current;
    if (current === undefined) {
      throw new Error('Deleting a notebook needs its current app shell.');
    }
    await drafts.remove(host.store, id);
    if (owner.current !== current) {
      return;
    }
    if (current.currentId === id) {
      host.navigate(host.paths.home);
    }
    void notebooks.refetch();
  };
}

/** @sideEffect Connects one shell's Redux ownership to the first-paint markup and browser viewport. */
function connectShell(store: Store<AppState>, browser: Window): () => void {
  const root = browser.document.documentElement;
  const column = browser.matchMedia(SIDEBAR_CHROME.columnQuery);
  store.dispatch(
    shellConnected({
      sidebar: readSidebarChoice(browser),
      mode: column.matches ? 'column' : 'drawer'
    })
  );
  root.setAttribute(SIDEBAR_CHROME.liveAttribute, '');
  if (!column.matches && root.dataset.sidebarDrawer === SIDEBAR_CHROME.earlyDrawer) {
    store.dispatch(drawerOpened());
  }
  let previous = store.getState().chrome.sidebar;
  const render = (): void => {
    const chrome = store.getState().chrome;
    const choice = chrome.sidebar;
    root.dataset.sidebar = choice;
    if (!chrome.isDrawerOpen && root.dataset.sidebarDrawer === SIDEBAR_CHROME.earlyDrawer) {
      retireEarlyDrawer(browser.document);
    }
    if (choice !== previous) {
      previous = choice;
      try {
        browser.localStorage.setItem(SIDEBAR_CHROME.storageKey, choice);
      } catch {
        // A browser that refuses storage still keeps the current page's choice.
      }
    }
  };
  render();
  const unsubscribe = store.subscribe(render);
  const onViewport = (): void => {
    store.dispatch(shellViewportChanged(column.matches ? 'column' : 'drawer'));
  };
  const onEarlyClosed = (): void => {
    store.dispatch(drawerClosed());
  };
  column.addEventListener('change', onViewport);
  browser.document.addEventListener(SIDEBAR_CHROME.closedEvent, onEarlyClosed);
  return () => {
    unsubscribe();
    column.removeEventListener('change', onViewport);
    browser.document.removeEventListener(SIDEBAR_CHROME.closedEvent, onEarlyClosed);
    root.removeAttribute(SIDEBAR_CHROME.liveAttribute);
    retireEarlyDrawer(browser.document);
  };
}

/** @sideEffect Reads the first-paint choice or browser storage when the shell mounts client-side. */
function readSidebarChoice(browser: Window): 'open' | 'closed' {
  const choice = browser.document.documentElement.dataset.sidebar;
  if (choice === 'open' || choice === 'closed') {
    return choice;
  }
  try {
    return browser.localStorage.getItem(SIDEBAR_CHROME.storageKey) === 'open' ? 'open' : 'closed';
  } catch {
    return 'closed';
  }
}

/** @sideEffect Releases bootstrap markup after native entry, a canceled open or shell retirement. */
function retireEarlyDrawer(document: Document): void {
  const root = document.documentElement;
  if (!root.hasAttribute('data-sidebar-drawer')) {
    return;
  }
  const track = document.getElementById(SIDEBAR_CHROME.sidebarId)?.parentElement;
  for (const element of track?.parentElement?.children ?? []) {
    if (element !== track) {
      element.removeAttribute('inert');
    }
  }
  delete root.dataset.sidebarDrawer;
}
