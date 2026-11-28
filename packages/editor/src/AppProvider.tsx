import {useHotkey} from '@tanstack/react-hotkeys';
import {QueryClientProvider, useQuery} from '@tanstack/react-query';
import type {QueryClient} from '@tanstack/react-query';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';
import {
  createContext,
  lazy,
  Suspense,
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
  readonly openSettings: () => void;
  readonly openShortcuts: () => void;
  /** The page's chosen overrides, without system-derived defaults. */
  readonly readPreferences: () => Preferences;
  /** Restores a full local snapshot without reporting an explicit edit. */
  readonly restorePreferences: (preferences: Preferences) => void;
};

/*
 * Constants.
 */

export const AppContext = createContext<AppContextValue | undefined>(undefined);
const SettingsDialog = lazy(() =>
  import('#/SettingsDialog.tsx').then(module => ({default: module.SettingsDialog}))
);
const ShortcutsDialog = lazy(() =>
  import('#/ShortcutsDialog.tsx').then(module => ({default: module.ShortcutsDialog}))
);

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
  const openSettings = useSettingsOpener(store, host);
  const openShortcuts = useShortcutsOpener(store);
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
        <AppContext value={{host, drafts, openSettings, openShortcuts, readPreferences, restorePreferences}}>
          {children}
          <SettingsLayer sections={host.slots?.settings} loadSections={host.slots?.loadSettings} />
          <ShortcutsLayer />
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
function useSettingsOpener(store: AppStore, host: EditorHost): () => void {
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
function useShortcutsOpener(store: AppStore): () => void {
  const deferred = useRef<number | undefined>(undefined);
  useEffect(() => () => window.cancelAnimationFrame(deferred.current ?? 0), []);
  const open = (): void => {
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
      open();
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

function ShortcutsLayer() {
  const isOpen = useAppSelector(selectIsShortcutsOpen);
  const hasOpened = useAppSelector(selectHasOpenedShortcuts);
  const dispatch = useAppDispatch();
  if (!hasOpened) {
    return undefined;
  }
  return (
    <Suspense>
      <ShortcutsDialog
        isOpen={isOpen}
        onOpenChange={isNextOpen => dispatch(isNextOpen ? shortcutsOpened() : shortcutsClosed())}
      />
    </Suspense>
  );
}

function SettingsLayer({
  sections,
  loadSections
}: {
  sections: NonNullable<EditorHost['slots']>['settings'];
  loadSections: NonNullable<EditorHost['slots']>['loadSettings'];
}) {
  const {host} = useApp();
  const pathname = host.usePathname();
  const hash = host.useHash();
  const isOpen = useAppSelector(selectIsSettingsOpen);
  const hasOpened = useAppSelector(selectHasOpenedSettings);
  const selected = useAppSelector(selectSettingsSection);
  const dispatch = useAppDispatch();
  const shouldPreserveAddress = useRef(false);
  const preparationId = useId();
  const prepared = useQuery({
    queryKey: ['settings-sections', preparationId],
    queryFn: loadSections ?? (() => sections ?? []),
    enabled: hasOpened && loadSections !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false
  });
  if (prepared.isError) {
    throw prepared.error;
  }
  if (!hasOpened || (loadSections !== undefined && prepared.isPending)) {
    return undefined;
  }
  return (
    <Suspense>
      <SettingsDialog
        isOpen={isOpen}
        onOpenChange={isNextOpen => {
          shouldPreserveAddress.current = false;
          dispatch(isNextOpen ? settingsOpened() : settingsClosed());
        }}
        onNavigate={() => {
          shouldPreserveAddress.current = true;
          dispatch(settingsNavigated());
        }}
        onExited={() => {
          // A link owns its destination while the sheet retires.
          if (shouldPreserveAddress.current) {
            shouldPreserveAddress.current = false;
            return;
          }
          // Fragment navigation restores page scrolling, so it waits until the sheet's scroll finishes.
          if (/^settings(?:\/|$)/.test(hash)) {
            host.navigate(pathname + window.location.search, {replace: true});
          }
        }}
        selected={selected}
        onSectionChange={section => dispatch(settingsSectionChanged(section))}
        sections={loadSections === undefined ? sections : prepared.data}
      />
    </Suspense>
  );
}
