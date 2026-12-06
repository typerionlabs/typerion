import {useHotkey} from '@tanstack/react-hotkeys';
import {QueryClientProvider, useQuery} from '@tanstack/react-query';
import type {QueryClient} from '@tanstack/react-query';
import {createLazyPart, useNeededPart} from '@typerionlabs/ui';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import type {ReactNode} from 'react';
import {Provider} from 'react-redux';

import {
  connectBrowserPreferences,
  readBrowserPreferences,
  restoreBrowserPreferences
} from '#/browserPreferences.ts';
import {createDraftSessions} from '#/draftSessions.ts';
import {checkIsPageCovered} from '#/lib/appHotkeys.ts';
import {SHORTCUTS} from '#/shortcuts.ts';
import {createAppStore, useAppDispatch, useAppSelector} from '#/state/app.ts';
import type {AppStore} from '#/state/app.ts';
import {
  drawerClosed,
  drawerOpened,
  shellConnected,
  sidebarResized,
  notebookCreationEnded,
  settingsClosed,
  settingsOpened,
  settingsNavigated,
  settingsSectionChanged,
  selectHasOpenedSettings,
  selectIsSettingsOpen,
  selectSettingsSection,
  shortcutsOpened,
  shortcutsClosed,
  selectIsShortcutsOpen,
  selectHasOpenedShortcuts
} from '#/state/chrome.ts';
import type {EditorHost} from '#/types/host.ts';
import type {PreferenceChange, Preferences} from '#/types/preferences.ts';

/*
 * Types.
 */

export type AppContextValue = {
  readonly host: EditorHost;
  readonly drafts: ReturnType<typeof createDraftSessions>;
  readonly returnRemovedNotebookHome: (removedPath: string, currentPath: string) => void;
  readonly prepareDialogs: () => void;
  readonly openSettings: () => void;
  readonly openShortcuts: () => void;
  /** The page's chosen overrides, without system-derived defaults. */
  readonly readPreferences: () => Preferences;
  /** Restores a full local snapshot without reporting an explicit edit. */
  readonly restorePreferences: (preferences: Preferences) => void;
};

type RemovedNotebookFocus = {
  readonly host: EditorHost;
  readonly sourcePath: string;
  readonly activeElement: Element | null;
};

type SettingsPreparation = {
  sections: NonNullable<EditorHost['slots']>['settings'];
  loadSections: NonNullable<EditorHost['slots']>['loadSettings'];
  shouldPrepare: boolean;
};

/*
 * Constants.
 */

export const AppContext = createContext<AppContextValue | undefined>(undefined);

/** The app's dialogs, out of the first load. One whose code fails closes, and opening it asks again. */
const SHORTCUTS_DIALOG = createLazyPart(() =>
  import('#/ShortcutsDialog.tsx').then(module => module.ShortcutsDialog)
);
const SETTINGS_DIALOG = createLazyPart(() =>
  import('#/SettingsDialog.tsx').then(module => module.SettingsDialog)
);

/*
 * Components.
 */

/** Owns one page's host, store and shared Settings dialog. */
export function AppProvider({
  host,
  queryClient,
  onPreferenceChange,
  children,
  scope
}: {
  host: EditorHost;
  queryClient: QueryClient;
  onPreferenceChange?: (change: PreferenceChange) => void;
  children: ReactNode;
  scope?: number;
}) {
  const [state, setState] = useState(() => createProviderState(scope));
  const current = state.scope === scope ? state : createProviderState(scope, state.store);
  if (current !== state) {
    setState(current);
  }
  const {store, drafts, shouldPrepareDialogs} = current;
  const prepareDialogs = () => {
    if (!current.shouldPrepareDialogs) {
      setState(previous => (previous === current ? {...current, shouldPrepareDialogs: true} : previous));
    }
  };
  const openSettings = useSettingsOpener(store, host, prepareDialogs);
  const openShortcuts = useShortcutsOpener(store, prepareDialogs);
  const notifyChange = useEffectEvent((change: PreferenceChange) => onPreferenceChange?.(change));
  const hasChangeObserver = onPreferenceChange !== undefined;
  const readPreferences = () => readBrowserPreferences(store, window);
  const restorePreferences = (preferences: Preferences) =>
    restoreBrowserPreferences(store, window, preferences);
  const pathname = host.usePathname();
  const returnRemovedNotebookHome = useRemovedNotebookHomeFocus(host, pathname);
  const previousPathname = useRef(pathname);
  useLayoutEffect(() => {
    const creation = store.getState().chrome.notebookCreation;
    if (creation !== undefined && pathname !== creation.sourcePath && pathname !== creation.targetPath) {
      store.dispatch(notebookCreationEnded(creation.requestId));
    }
    if (previousPathname.current !== pathname) {
      previousPathname.current = pathname;
      store.dispatch(drawerClosed());
    }
  }, [pathname, store]);
  useLayoutEffect(
    () => connectBrowserPreferences(store, window, hasChangeObserver ? notifyChange : undefined),
    [store, hasChangeObserver]
  );
  return (
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <AppContext
          value={{
            host,
            drafts,
            returnRemovedNotebookHome,
            openSettings,
            openShortcuts,
            prepareDialogs,
            readPreferences,
            restorePreferences
          }}
        >
          {children}
          <SettingsLayer
            key={`settings:${scope}`}
            sections={host.slots?.settings}
            loadSections={host.slots?.loadSettings}
            shouldPrepare={shouldPrepareDialogs}
          />
          <ShortcutsLayer key={`shortcuts:${scope}`} shouldPrepare={shouldPrepareDialogs} />
        </AppContext>
      </Provider>
    </QueryClientProvider>
  );
}

/*
 * Hooks.
 */

/**
 * Loads `part` once `shouldPrepare`, ahead of a press. A failure here says nothing: the press that wants
 * the part tries again and says so.
 * @sideEffect Loads the part.
 */
function usePreparedPart(part: {readonly load: () => Promise<unknown>}, shouldPrepare: boolean): void {
  useEffect(() => {
    if (shouldPrepare) {
      part.load().catch(() => undefined);
    }
  }, [part, shouldPrepare]);
}

/** @throws Outside the page's `AppProvider`. */
export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('An app page rendered outside its `AppProvider`.');
  }
  return context;
}

/** @sideEffect Returns an accepted current deletion home and focuses its main action. */
function useRemovedNotebookHomeFocus(
  host: EditorHost,
  pathname: string
): (removedPath: string, currentPath: string) => void {
  const pending = useRef<RemovedNotebookFocus | undefined>(undefined);
  useEffect(() => {
    const request = pending.current;
    if (request === undefined) {
      return;
    }
    if (request.host !== host || (pathname !== request.sourcePath && pathname !== host.paths.home)) {
      pending.current = undefined;
      return;
    }
    if (pathname !== host.paths.home) {
      return;
    }
    const restore = (): void => {
      // A route that is still loading keeps its previous page in the document, hidden. A hidden action
      // can't take focus, so this waits for the shown one.
      const target = [
        ...document.querySelectorAll<HTMLElement>('main [data-early-action="new-notebook-pageRow"]')
      ].find(action => action.getClientRects().length > 0);
      if (target === undefined) {
        return;
      }
      const active = document.activeElement;
      if (active === document.body || active === request.activeElement) {
        target.focus();
      }
      observer.disconnect();
      pending.current = undefined;
    };
    const observer = new MutationObserver(restore);
    // A suspended page shows again through its `style`, with no node added.
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style']
    });
    restore();
    return () => observer.disconnect();
  }, [host, pathname]);
  return (removedPath, currentPath) => {
    if (removedPath !== currentPath) {
      return;
    }
    pending.current = {host, sourcePath: pathname, activeElement: document.activeElement};
    host.navigate(host.paths.home);
  };
}

/** @sideEffect Defers Settings until the current focus scope retires. */
function useSettingsOpener(store: AppStore, host: EditorHost, prepareDialogs: () => void): () => void {
  const deferred = useRef<number | undefined>(undefined);
  const hash = host.useHash();
  useEffect(() => {
    const address = /^settings(?:\/([^/]+))?$/.exec(hash);
    if (address !== null) {
      store.dispatch(settingsOpened(address[1]));
    }
  }, [hash, store]);
  useEffect(() => () => window.cancelAnimationFrame(deferred.current ?? 0), []);
  return () => {
    prepareDialogs();
    window.cancelAnimationFrame(deferred.current ?? 0);
    // Menus restore their opener before the dialog takes focus.
    deferred.current = window.requestAnimationFrame(() => {
      deferred.current = window.requestAnimationFrame(() => {
        store.dispatch(settingsOpened());
      });
    });
  };
}

/** @sideEffect Opens shortcut help after the menu restores its trigger's focus. */
function useShortcutsOpener(store: AppStore, prepareDialogs: () => void): () => void {
  const deferred = useRef<number | undefined>(undefined);
  useEffect(() => () => window.cancelAnimationFrame(deferred.current ?? 0), []);
  const open = (): void => {
    prepareDialogs();
    window.cancelAnimationFrame(deferred.current ?? 0);
    deferred.current = window.requestAnimationFrame(() => {
      deferred.current = window.requestAnimationFrame(() => store.dispatch(shortcutsOpened()));
    });
  };
  useHotkey(
    SHORTCUTS.shortcuts.keys[0],
    event => {
      if (
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        checkIsPageCovered() ||
        checkIsTypingTarget(event.composedPath()[0])
      ) {
        return;
      }
      event.preventDefault();
      prepareDialogs();
      store.dispatch(shortcutsOpened());
    },
    {
      ignoreInputs: false,
      preventDefault: false,
      stopPropagation: false,
      ignoreDefaultPrevented: true,
      platform: readKeyboardPlatform()
    }
  );
  return open;
}

/** @sideEffect Retires the Settings address without interrupting the sheet's scroll. */
function useSettingsOpenChange() {
  const {host} = useApp();
  const pathname = host.usePathname();
  const hash = host.useHash();
  const dispatch = useAppDispatch();
  return (isNextOpen: boolean): void => {
    dispatch(isNextOpen ? settingsOpened() : settingsClosed());
    if (!isNextOpen && /^settings(?:\/|$)/.test(hash)) {
      host.navigate(pathname + window.location.search, {replace: true, scroll: 'preserve'});
    }
  };
}

/** @sideEffect Loads a host's complete section code independently of its request-backed values. */
function useSettingsSections({
  sections,
  loadSections,
  shouldPrepare,
  isOpen
}: SettingsPreparation & {readonly isOpen: boolean}) {
  const preparationId = useId();
  const prepared = useQuery({
    queryKey: ['settings-sections', preparationId],
    queryFn: loadSections ?? (() => sections ?? []),
    enabled: shouldPrepare && loadSections !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false
  });
  if (prepared.isError && isOpen) {
    throw prepared.error;
  }
  return loadSections === undefined ? sections : prepared.data;
}

/*
 * Helpers.
 */

function checkIsTypingTarget(target: EventTarget | undefined): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  return (
    target.closest(
      'input, textarea, select, [role="textbox"], [role="searchbox"], [role="combobox"], [contenteditable]'
    ) !== null
  );
}

function ShortcutsLayer({shouldPrepare}: {readonly shouldPrepare: boolean}) {
  const isOpen = useAppSelector(selectIsShortcutsOpen);
  const hasOpened = useAppSelector(selectHasOpenedShortcuts);
  const dispatch = useAppDispatch();
  usePreparedPart(SHORTCUTS_DIALOG, shouldPrepare);
  const {loaded: ShortcutsDialog} = useNeededPart(SHORTCUTS_DIALOG, hasOpened, {
    attempt: isOpen,
    onFailed: () => dispatch(shortcutsClosed())
  });
  if (ShortcutsDialog === undefined) {
    return undefined;
  }
  return (
    <ShortcutsDialog
      isOpen={isOpen}
      onOpenChange={isNextOpen => dispatch(isNextOpen ? shortcutsOpened() : shortcutsClosed())}
    />
  );
}

function SettingsLayer({sections, loadSections, shouldPrepare}: SettingsPreparation) {
  const onOpenChange = useSettingsOpenChange();
  const isOpen = useAppSelector(selectIsSettingsOpen);
  const hasOpened = useAppSelector(selectHasOpenedSettings);
  const selected = useAppSelector(selectSettingsSection);
  const dispatch = useAppDispatch();
  const prepared = useSettingsSections({
    sections,
    loadSections,
    shouldPrepare: shouldPrepare || hasOpened,
    isOpen
  });
  usePreparedPart(SETTINGS_DIALOG, shouldPrepare);
  const {loaded: SettingsDialog} = useNeededPart(SETTINGS_DIALOG, hasOpened, {
    attempt: isOpen,
    onFailed: () => dispatch(settingsClosed())
  });
  if (SettingsDialog === undefined || (loadSections !== undefined && prepared === undefined)) {
    return undefined;
  }
  return (
    <SettingsDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      onNavigate={() => {
        dispatch(settingsNavigated());
      }}
      selected={selected}
      onSectionChange={section => dispatch(settingsSectionChanged(section))}
      sections={prepared}
    />
  );
}

/*
 * Helpers.
 */

/** Keeps browser chrome while dropping injected reducers, editor access and account dialogs. */
function createProviderState(scope: number | undefined, previous?: AppStore) {
  const store = createAppStore();
  if (previous !== undefined) {
    const chrome = previous.getState().chrome;
    store.dispatch(shellConnected({sidebar: chrome.sidebar, mode: chrome.mode}));
    store.dispatch(sidebarResized(chrome.sidebarWidth));
    if (chrome.isDrawerOpen) {
      store.dispatch(drawerOpened());
    }
  }
  return {scope, store, drafts: createDraftSessions(), shouldPrepareDialogs: false};
}
