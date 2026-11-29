import {QueryClient} from '@tanstack/react-query';
import {useState} from 'react';
import type {ReactNode} from 'react';
import {Provider} from 'react-redux';

import {AppProvider} from '#/AppProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {ReadyRuntime} from '#/runtimeLoad.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Components.
 */

/** Supplies isolated editor state without starting a notebook or sandbox. */
export function EditorStoryHost({children}: {children: ReactNode}) {
  const [store] = useState(createEditorStore);
  return (
    <Provider store={store}>
      <ReadyRuntime>
        <main>{children}</main>
      </ReadyRuntime>
    </Provider>
  );
}

/** Supplies the same in-memory host as the draft stories, without mounting a draft. */
export function AppStoryHost({children}: {children: (host: EditorHost) => ReactNode}) {
  const [host] = useState(() => createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}));
  const [queryClient] = useState(() => new QueryClient());
  return (
    <AppProvider host={host} queryClient={queryClient}>
      <main>{children(host)}</main>
    </AppProvider>
  );
}
