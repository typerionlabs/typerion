import {QueryClientProvider} from '@tanstack/react-query';
import type {QueryClient} from '@tanstack/react-query';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import type {NotebookChecker} from '@typerionlabs/compiler/browser';
import {createContext, useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Provider} from 'react-redux';

import {connectBrowserPreferences} from '#/browserPreferences.ts';
import {drawerClosed} from '#/state/chrome.ts';
import {createEditorStore} from '#/state/store.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const EditorContext = createContext<
  {readonly host: EditorHost; readonly checker: NotebookChecker} | undefined
>(undefined);

/*
 * Components.
 */

/**
 * Gives the editor its host, and makes the editor's own store, one per page in the browser and one per
 * request on the server. The host owns the `QueryClient`, so it and the editor share one. The checker's
 * worker starts on the first check, never on render, so the page server-renders without it.
 */
export function EditorProvider({
  host,
  queryClient,
  children
}: {
  host: EditorHost;
  queryClient: QueryClient;
  children: ReactNode;
}) {
  const [checker] = useState(() => createNotebookChecker({resolve: host.resolve}));
  const [store] = useState(createEditorStore);
  const pathname = host.usePathname();
  const previousPathname = useRef(pathname);
  useLayoutEffect(() => {
    if (previousPathname.current !== pathname) {
      previousPathname.current = pathname;
      store.dispatch(drawerClosed());
    }
  }, [pathname, store]);
  useEffect(() => () => checker.dispose(), [checker]);
  useEffect(() => connectBrowserPreferences(store, window), [store]);
  return (
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <EditorContext value={{host, checker}}>{children}</EditorContext>
      </Provider>
    </QueryClientProvider>
  );
}

/*
 * Helpers.
 */

/** @throws Outside an `EditorProvider`, which every editor page sits in. */
export function useEditor(): {readonly host: EditorHost; readonly checker: NotebookChecker} {
  const context = useContext(EditorContext);
  if (context === undefined) {
    throw new Error('An editor page rendered outside its `EditorProvider`.');
  }
  return context;
}
