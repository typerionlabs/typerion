import {QueryClientProvider} from '@tanstack/react-query';
import type {QueryClient} from '@tanstack/react-query';
import {createContext, useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Provider} from 'react-redux';

import {connectBrowserPreferences} from '#/browserPreferences.ts';
import {createDraftSessions} from '#/draftSessions.ts';
import {createAppStore} from '#/state/app.ts';
import {drawerClosed} from '#/state/chrome.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const AppContext = createContext<
  {readonly host: EditorHost; readonly drafts: ReturnType<typeof createDraftSessions>} | undefined
>(undefined);

/*
 * Components.
 */

/** Owns the host and lightweight store once per browser page or server request. */
export function AppProvider({
  host,
  queryClient,
  children
}: {
  host: EditorHost;
  queryClient: QueryClient;
  children: ReactNode;
}) {
  const [store] = useState(createAppStore);
  const [drafts] = useState(createDraftSessions);
  const pathname = host.usePathname();
  const previousPathname = useRef(pathname);
  useLayoutEffect(() => {
    if (previousPathname.current !== pathname) {
      previousPathname.current = pathname;
      store.dispatch(drawerClosed());
    }
  }, [pathname, store]);
  useEffect(() => connectBrowserPreferences(store, window), [store]);
  return (
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <AppContext value={{host, drafts}}>{children}</AppContext>
      </Provider>
    </QueryClientProvider>
  );
}

/*
 * Helpers.
 */

/** @throws Outside the page's `AppProvider`. */
export function useApp() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('An app page rendered outside its `AppProvider`.');
  }
  return context;
}
