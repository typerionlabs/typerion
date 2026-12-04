import type {Store} from '@reduxjs/toolkit';
import {useHotkey} from '@tanstack/react-hotkeys';
import {replaceEqualDeep, useQueries, useQueryClient} from '@tanstack/react-query';
import {createLazyPart, useIntentPreparation, useIsHydrated, useNeededPart} from '@typerionlabs/ui';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';
import {useContext, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ComponentProps, ReactNode} from 'react';
import {createPortal} from 'react-dom';

import {useApp} from '#/AppProvider.tsx';
import type {DeferredSidebarProps} from '#/DeferredShell.tsx';
import {watchControlAnchors} from '#/lib/controlAnchors.ts';
import {computeNotebookList, NOTEBOOKS_QUERY_KEY} from '#/lib/notebookList.ts';
import {parseSidebarPreference} from '#/lib/sidebarBootstrap.ts';
import {formatSidebarPreference} from '#/lib/sidebarPreference.ts';
import {ShellContext} from '#/shellContext.ts';
import {ShellLayout} from '#/ShellLayout.tsx';
import {focusSidebarToggle, SHELL_SCRIPT, SIDEBAR_CHROME, SIDEBAR_HOTKEY} from '#/shellScript.ts';
import {SidebarColumnToggle} from '#/SidebarColumnToggle.tsx';
import {SidebarContents} from '#/SidebarContents.tsx';
import {SidebarInteractions} from '#/SidebarInteractions.tsx';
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
  sidebarToggled,
  sidebarResized
} from '#/state/chrome.ts';
import {retryUnlessRefused} from '#/storeRefusal.ts';
import type {EditorHost, NotebookGroup, NotebookStore, NotebookSummary} from '#/types/host.ts';
import type {SidebarNotebookGroup} from '#/types/sidebar.ts';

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

type NotebookRemovals = ReadonlyMap<
  GroupOwner,
  {readonly ids: ReadonlySet<string>; readonly problem: string | undefined}
>;

type RemovedNotebookRows = {
  readonly rows: readonly NotebookSummary[];
  isRestoring: boolean;
};

/*
 * Constants.
 */

/** The phone's drawer. One that fails to load closes, and loads again on the next opening. */
const SIDEBAR_DRAWER = createLazyPart(() =>
  import('#/SidebarDrawer.tsx').then(module => module.SidebarDrawer)
);

/*
 * Components.
 */

/** The notebooks column or phone drawer around a page whose `PageFrame` owns its main landmark. */
export function AppShell({
  currentId,
  sidebarMount,
  children
}: {
  currentId: string | undefined;
  sidebarMount?: DeferredSidebarProps;
  children: ReactNode;
}) {
  const shell = useContext(ShellContext);
  if (shell !== undefined && sidebarMount === undefined) {
    return children;
  }
  return (
    <OwnedShell currentId={currentId} sidebarMount={sidebarMount}>
      {children}
    </OwnedShell>
  );
}

function OwnedShell({currentId, sidebarMount, children}: ComponentProps<typeof AppShell>) {
  const {host} = useApp();
  useDialogPreparation(sidebarMount);
  const store = useAppStore();
  const dispatch = useAppDispatch();
  const groups = useNotebookGroups(host, currentId);
  const isSidebarShown = useAppSelector(selectIsSidebarShown);
  const isDrawerOpen = useAppSelector(selectIsDrawerOpen);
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
  const toggleSidebar = (): void => toggleShell(store);
  useHotkey(SIDEBAR_HOTKEY, toggleSidebar, {platform: readKeyboardPlatform()});
  const onChromeChange = sidebarMount?.onChromeChange;
  useLayoutEffect(() => {
    onChromeChange?.({
      isSidebarShown,
      isDrawerOpen,
      mode,
      toggleSidebar: () => toggleShell(store),
      closeDrawer: () => {
        store.dispatch(drawerClosed());
      }
    });
  }, [onChromeChange, isSidebarShown, isDrawerOpen, mode, store]);

  return (
    <ShellContext value={{isSidebarShown, isDrawerOpen, mode, toggleSidebar, closeDrawer}}>
      <ShellBody currentId={currentId} groups={groups} sidebarMount={sidebarMount}>
        {children}
      </ShellBody>
      <ShellDrawer currentId={currentId} groups={groups} />
      {sidebarMount === undefined && <Script>{SHELL_SCRIPT}</Script>}
    </ShellContext>
  );
}

function ShellBody({
  currentId,
  groups,
  sidebarMount,
  children
}: {
  currentId: string | undefined;
  groups: readonly SidebarNotebookGroup[];
  sidebarMount: DeferredSidebarProps | undefined;
  children: ReactNode;
}) {
  const sidebar = (
    <SidebarContents
      control={
        <>
          <SidebarColumnToggle />
          <SidebarInteractions
            currentId={currentId}
            preparation={sidebarMount === undefined ? 'direct' : 'deferred'}
          />
        </>
      }
      currentId={currentId}
      groups={groups}
    />
  );
  if (sidebarMount !== undefined) {
    return sidebarMount.target === undefined ? sidebar : createPortal(sidebar, sidebarMount.target);
  }
  return <ShellLayout sidebar={sidebar}>{children}</ShellLayout>;
}

function ShellDrawer({
  currentId,
  groups
}: {
  currentId: string | undefined;
  groups: readonly SidebarNotebookGroup[];
}) {
  const hasDrawer = useAppSelector(selectHasDrawer);
  const isDrawerOpen = useAppSelector(selectIsDrawerOpen);
  const dispatch = useAppDispatch();
  const {loaded: SidebarDrawer} = useNeededPart(SIDEBAR_DRAWER, hasDrawer, {
    attempt: isDrawerOpen,
    onFailed: () => dispatch(drawerClosed())
  });
  if (SidebarDrawer === undefined) {
    return undefined;
  }
  return (
    <SidebarDrawer
      key={currentId}
      isOpen={isDrawerOpen}
      onOpenChange={isOpen => dispatch(isOpen ? drawerOpened() : drawerClosed())}
      onTakeOver={() => retireEarlyDrawer(document)}
      currentId={currentId}
      groups={groups}
    />
  );
}

/*
 * Hooks.
 */

/** @sideEffect Warms app dialogs on idle, never from a reader's deferred sidebar. */
function useDialogPreparation(sidebarMount: DeferredSidebarProps | undefined): void {
  const {prepareDialogs} = useApp();
  useIntentPreparation(sidebarMount === undefined ? prepareDialogs : undefined);
}

/** @sideEffect Subscribes each group to its own notebook changes. */
function useNotebookGroups(host: EditorHost, currentId: string | undefined): readonly SidebarNotebookGroup[] {
  const {drafts} = useApp();
  const [removals, setRemovals] = useState<NotebookRemovals>(new Map());
  const [removedRows] = useState(() => new WeakMap<GroupOwner, Map<string, RemovedNotebookRows>>());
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
    setRemovals(
      previous => new Map([...previous].filter(([owner]) => activeOwnership.groups.includes(owner)))
    );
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
      const owner = activeOwnership.groups[index]!;
      const query = {
        queryKey: keys[index]!,
        queryFn: group.store.list,
        retry: retryUnlessRefused,
        structuralSharing: (previous: unknown, next: unknown) => {
          const restoring = removedRows.get(owner);
          const before = [...(restoring ?? [])].reduce(
            (rows, [id, removal]) => restoreNotebookRow(rows, removal.rows, id),
            previous as readonly NotebookSummary[] | undefined
          );
          const ordered = computeNotebookList(
            before,
            next as readonly NotebookSummary[],
            currentId !== undefined && group.edit(currentId) === pathname ? currentId : undefined
          );
          for (const [id, removal] of restoring ?? []) {
            if (removal.isRestoring && ordered.some(row => row.id === id)) {
              restoring?.delete(id);
            }
          }
          return replaceEqualDeep(previous, ordered);
        },
        placeholderData: isHydrated
          ? () => {
              const kept = group.store.readKeptList();
              return group.ownerKey !== undefined && kept.length === 0
                ? undefined
                : computeNotebookList(undefined, kept, undefined);
            }
          : undefined
      };
      if (group.initialNotebooks === undefined) {
        return query;
      }
      return {
        ...query,
        initialData: computeNotebookList(undefined, group.initialNotebooks, undefined),
        refetchOnMount: false
      };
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
    const readCurrent = () => {
      const current = live.current;
      return current?.host === host && current.groups.includes(owner) ? current : undefined;
    };
    return {
      group,
      currentId:
        isDefault || (currentId !== undefined && group.edit(currentId) === pathname) ? currentId : undefined,
      notebooks:
        query.data === undefined
          ? query
          : {...query, data: query.data.filter(row => !removals.get(owner)?.ids.has(row.id))},
      removalProblem: removals.get(owner)?.problem,
      onRemove: async id => {
        if (readCurrent() === undefined) {
          throw new Error('Deleting a notebook needs its current app shell.');
        }
        const remembered = removedRows.get(owner) ?? new Map<string, RemovedNotebookRows>();
        const rows = [...remembered].reduce(
          (current, [removedId, removal]) => restoreNotebookRow(current, removal.rows, removedId),
          query.data
        );
        remembered.set(id, {rows: rows ?? [], isRestoring: false});
        removedRows.set(owner, remembered);
        setRemovals(previous => {
          const next = new Map(previous);
          next.set(owner, {ids: new Set([...(previous.get(owner)?.ids ?? []), id]), problem: undefined});
          return next;
        });
        try {
          await drafts.remove(group.store, id);
        } catch (error) {
          if (readCurrent() !== undefined) {
            const removal = remembered.get(id);
            if (removal !== undefined) {
              removal.isRestoring = true;
            }
            setRemovals(previous => {
              const next = new Map(previous);
              const ids = new Set(previous.get(owner)?.ids);
              ids.delete(id);
              const detail = error instanceof Error ? ` ${error.message}` : '';
              next.set(owner, {ids, problem: `The notebook wasn't deleted.${detail}`});
              return next;
            });
          }
          throw error;
        }
        remembered.delete(id);
        const current = readCurrent();
        if (current === undefined) {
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

/** Keeps a refused deletion in its old slot even when a pending store refresh omitted its row. */
function restoreNotebookRow(
  current: readonly NotebookSummary[] | undefined,
  previous: readonly NotebookSummary[],
  id: string
): readonly NotebookSummary[] | undefined {
  const index = previous.findIndex(row => row.id === id);
  const notebook = previous[index];
  if (current === undefined || notebook === undefined || current.some(row => row.id === id)) {
    return current;
  }
  const next = previous.find((row, position) => position > index && current.some(kept => kept.id === row.id));
  const insertion = next === undefined ? current.length : current.findIndex(row => row.id === next.id);
  return current.toSpliced(insertion, 0, notebook);
}

/** @sideEffect Toggles the current column or drawer in the shell store. */
function toggleShell(store: Store<AppState>): void {
  const current = store.getState().chrome;
  if (current.mode === 'column') {
    const activeElement = document.activeElement ?? undefined;
    store.dispatch(sidebarToggled());
    focusSidebarToggle(
      SIDEBAR_CHROME.sidebarId,
      current.sidebar === 'closed' ? 'open' : 'closed',
      activeElement
    );
    return;
  }
  store.dispatch(current.isDrawerOpen ? drawerClosed() : drawerOpened());
}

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
  const width = Number(root.style.getPropertyValue('--sidebar-width').replace('px', ''));
  if (width > 0) {
    store.dispatch(sidebarResized(width));
  }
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
  const remembered = {width: store.getState().chrome.sidebarWidth};
  const render = (): void => {
    const chrome = store.getState().chrome;
    const choice = chrome.sidebar;
    root.dataset.sidebar = choice;
    root.style.setProperty('--sidebar-width', `${chrome.sidebarWidth}px`);
    root.setAttribute(
      SIDEBAR_CHROME.pressOwnerAttribute,
      chrome.mode === 'column' ? '' : SIDEBAR_CHROME.sidebarId
    );
    if (!chrome.isDrawerOpen && root.dataset.sidebarDrawer === SIDEBAR_CHROME.earlyDrawer) {
      retireEarlyDrawer(browser.document);
    }
    if (choice !== previous || chrome.sidebarWidth !== remembered.width) {
      previous = choice;
      remembered.width = chrome.sidebarWidth;
      try {
        browser.localStorage.setItem(
          SIDEBAR_CHROME.storageKey,
          formatSidebarPreference(choice, chrome.sidebarWidth)
        );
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
    return parseSidebarPreference(
      browser.localStorage.getItem(SIDEBAR_CHROME.storageKey) ?? undefined,
      'closed'
    ).sidebar;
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
