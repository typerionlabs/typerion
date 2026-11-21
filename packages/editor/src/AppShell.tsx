import type {Store} from '@reduxjs/toolkit';
import {useHotkey} from '@tanstack/react-hotkeys';
import {useQueries, useQueryClient} from '@tanstack/react-query';
import {useIsHydrated} from '@typerionlabs/ui';
import {lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {watchControlAnchors} from '#/lib/controlAnchors.ts';
import {NOTEBOOKS_QUERY_KEY} from '#/lib/notebookList.ts';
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
import {retryUnlessRefused} from '#/storeRefusal.ts';
import type {EditorHost, NotebookGroup, NotebookStore} from '#/types/host.ts';
import type {SidebarNotebookGroup} from '#/types/sidebar.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type GroupOwner = {
  readonly key: string;
  readonly ownerKey: string | undefined;
  readonly store: NotebookStore;
  readonly revision: number;
};

type GroupOwnership = {
  readonly host: EditorHost;
  readonly revision: number;
  readonly groups: readonly GroupOwner[];
};

/*
 * Constants.
 */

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
  const groups = useNotebookGroups(host, currentId);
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
  useEffect(watchControlAnchors, []);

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
            <SidebarContents placement="sidebar" currentId={currentId} groups={groups} />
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
            onTakeOver={() => retireEarlyDrawer(document)}
            currentId={currentId}
            groups={groups}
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

/*
 * Hooks.
 */

/** @sideEffect Subscribes each group to its own notebook changes. */
function useNotebookGroups(host: EditorHost, currentId: string | undefined): readonly SidebarNotebookGroup[] {
  const {drafts} = useApp();
  const listId = useId();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const pathname = host.usePathname();
  const isDefault = host.notebookGroups === undefined || host.notebookGroups.length === 0;
  const groups: readonly NotebookGroup[] = isDefault
    ? [{key: 'notebooks', label: 'Notebooks', store: host.store, edit: host.paths.edit, ownerKey: undefined}]
    : host.notebookGroups!;
  if (new Set(groups.map(group => group.key)).size !== groups.length) {
    throw new Error('Notebook group keys must be unique.');
  }
  const [ownership, setOwnership] = useState<GroupOwnership>(() => ({
    host,
    revision: 0,
    groups: groups.map(group => ({key: group.key, ownerKey: group.ownerKey, store: group.store, revision: 0}))
  }));
  const activeOwnership = computeGroupOwnership(host, groups, ownership);
  if (activeOwnership !== ownership) {
    setOwnership(activeOwnership);
  }
  const keys = activeOwnership.groups.map(owner => [
    ...NOTEBOOKS_QUERY_KEY,
    listId,
    owner.key,
    owner.ownerKey,
    owner.revision
  ]);
  const notebooks = useQueries({
    queries: groups.map((group, index) => {
      const query = {
        queryKey: keys[index]!,
        queryFn: group.store.list,
        retry: retryUnlessRefused,
        placeholderData: !isDefault && isHydrated ? () => group.store.readKeptList() : undefined
      };
      if (group.initialNotebooks === undefined) {
        return query;
      }
      return {...query, initialData: group.initialNotebooks, refetchOnMount: false};
    })
  });
  useEffect(() => {
    const unsubscribes = activeOwnership.groups.map(owner =>
      owner.store.subscribe(
        () =>
          void queryClient.refetchQueries({
            queryKey: [...NOTEBOOKS_QUERY_KEY, listId, owner.key, owner.ownerKey, owner.revision],
            exact: true
          })
      )
    );
    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  }, [activeOwnership, queryClient, listId]);
  const live = useRef<{host: EditorHost; groups: readonly GroupOwner[]; pathname: string} | undefined>(
    undefined
  );
  useLayoutEffect(() => {
    live.current = {host, groups: activeOwnership.groups, pathname};
    return () => {
      live.current = undefined;
    };
  }, [host, activeOwnership, pathname]);
  return groups.map((group, index) => {
    const owner = activeOwnership.groups[index]!;
    const query = notebooks[index]!;
    return {
      group,
      currentId:
        isDefault || (currentId !== undefined && group.edit(currentId) === pathname) ? currentId : undefined,
      notebooks: query,
      onRemove: async id => {
        if (live.current?.host !== host || !live.current.groups.includes(owner)) {
          throw new Error('Deleting a notebook needs its current app shell.');
        }
        await drafts.remove(group.store, id);
        const current = live.current;
        if (current?.host !== host || !current.groups.includes(owner)) {
          return;
        }
        if (group.edit(id) === current.pathname) {
          host.navigate(host.paths.home);
        }
        void query.refetch();
      }
    };
  });
}

/*
 * Helpers.
 */

/** Keeps unchanged groups' query and pending-removal identities when another group changes. */
function computeGroupOwnership(
  host: EditorHost,
  groups: readonly NotebookGroup[],
  previous: GroupOwnership
): GroupOwnership {
  if (
    previous.host === host &&
    groups.length === previous.groups.length &&
    groups.every((group, index) => {
      const owner = previous.groups[index];
      return owner?.key === group.key && owner.ownerKey === group.ownerKey && owner.store === group.store;
    })
  ) {
    return previous;
  }
  const revision = previous.revision + 1;
  return {
    host,
    revision,
    groups: groups.map(group => {
      const kept =
        previous.host === host
          ? previous.groups.find(
              owner =>
                owner.key === group.key && owner.ownerKey === group.ownerKey && owner.store === group.store
            )
          : undefined;
      return kept ?? {key: group.key, ownerKey: group.ownerKey, store: group.store, revision};
    })
  };
}

/** @sideEffect Connects one shell's Redux ownership to the first-paint markup and browser viewport. */
function connectShell(store: Store<AppState>, browser: Window): () => void {
  const root = browser.document.documentElement;
  const sidebar = browser.document.getElementById(SIDEBAR_CHROME.sidebarId);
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
    // Effect replay keeps the shell's DOM connected until the native drawer can take over.
    if (sidebar?.isConnected !== true) {
      retireEarlyDrawer(browser.document);
    }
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
