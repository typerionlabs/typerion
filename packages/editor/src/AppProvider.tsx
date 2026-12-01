import {useHotkey} from '@tanstack/react-hotkeys';
import {QueryClientProvider, useQuery} from '@tanstack/react-query';
import type {QueryClient} from '@tanstack/react-query';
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
  readonly prepareDialogs: () => void;
  readonly openSettings: () => void;
  readonly openShortcuts: () => void;
  /** The page's chosen overrides, without system-derived defaults. */
  readonly readPreferences: () => Preferences;
  /** Restores a full local snapshot without reporting an explicit edit. */
  readonly restorePreferences: (preferences: Preferences) => void;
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

/*
 * Components.
 */

/** Owns one page's host, store and shared Settings dialog. */
export function AppProvider({
  host,
  queryClient,
  onPreferenceChange,
  children
}: {
  host: EditorHost;
  queryClient: QueryClient;
  onPreferenceChange?: (change: PreferenceChange) => void;
  children: ReactNode;
}) {
  const [store] = useState(createAppStore);
  const [drafts] = useState(createDraftSessions);
  const [shouldPrepareDialogs, setShouldPrepareDialogs] = useState(false);
  const prepareDialogs = () => setShouldPrepareDialogs(true);
  const openSettings = useSettingsOpener(store, host, prepareDialogs);
  const openShortcuts = useShortcutsOpener(store, prepareDialogs);
  const notifyChange = useEffectEvent((change: PreferenceChange) => onPreferenceChange?.(change));
  const hasChangeObserver = onPreferenceChange !== undefined;
  const readPreferences = () => readBrowserPreferences(store, window);
  const restorePreferences = (preferences: Preferences) =>
    restoreBrowserPreferences(store, window, preferences);
  const pathname = host.usePathname();
  const previousPathname = useRef(pathname);
  useLayoutEffect(() => {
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
            openSettings,
            openShortcuts,
            prepareDialogs,
            readPreferences,
            restorePreferences
          }}
        >
          {children}
          <SettingsLayer
            sections={host.slots?.settings}
            loadSections={host.slots?.loadSettings}
            shouldPrepare={shouldPrepareDialogs}
          />
          <ShortcutsLayer shouldPrepare={shouldPrepareDialogs} />
        </AppContext>
      </Provider>
    </QueryClientProvider>
  );
}

/*
 * Hooks.
 */

/** @throws Outside the page's `AppProvider`. */
export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('An app page rendered outside its `AppProvider`.');
  }
  return context;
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
  const code = useQuery({
    queryKey: ['shortcuts-dialog-code'],
    queryFn: () => import('#/ShortcutsDialog.tsx'),
    enabled: shouldPrepare || hasOpened,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false
  });
  if (code.isError && isOpen) {
    throw code.error;
  }
  const ShortcutsDialog = code.data?.ShortcutsDialog;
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
  const code = useQuery({
    queryKey: ['settings-dialog-code'],
    queryFn: () => import('#/SettingsDialog.tsx'),
    enabled: shouldPrepare || hasOpened,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false
  });
  if (code.isError && isOpen) {
    throw code.error;
  }
  const SettingsDialog = code.data?.SettingsDialog;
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
