import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import type {NotebookChecker} from '@typerionlabs/compiler/browser';
import {createContext, useContext, useEffect, useState} from 'react';
import type {ReactNode} from 'react';
import {Provider} from 'react-redux';

import {useApp} from '#/AppProvider.tsx';
import {useAppStore} from '#/state/app.ts';
import {injectEditorStore} from '#/state/store.ts';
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

/** Keeps the author session's checker warm across notebook changes, until the session closes. */
export function EditorProvider({children}: {children: ReactNode}) {
  const {host} = useApp();
  const appStore = useAppStore();
  const [store] = useState(() => injectEditorStore(appStore));
  const [checker] = useState(() => createNotebookChecker({resolve: host.resolve}));
  useEffect(() => () => checker.dispose(), [checker]);
  return (
    <Provider store={store}>
      <EditorContext value={{host, checker}}>{children}</EditorContext>
    </Provider>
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
