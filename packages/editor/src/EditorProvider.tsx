import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import type {NotebookChecker} from '@typerionlabs/compiler/browser';
import {createContext, useContext, useEffect, useState} from 'react';
import type {ReactNode} from 'react';
import {Provider} from 'react-redux';

import {useApp} from '#/AppProvider.tsx';
import type {DraftHolds} from '#/lib/draftText.ts';
import {useAppStore} from '#/state/app.ts';
import {injectEditorStore} from '#/state/store.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Types.
 */

type EditorContextValue = {
  readonly host: EditorHost;
  readonly checker: NotebookChecker;
  readonly holds: DraftHolds | undefined;
};

/*
 * Constants.
 */

const EditorContext = createContext<EditorContextValue | undefined>(undefined);

/*
 * Components.
 */

/**
 * Keeps the author session's checker warm across notebook changes, until the session closes. A draft
 * page passes its `holds`, which its fields take while they hold a draft.
 */
export function EditorProvider({holds, children}: {holds?: DraftHolds; children: ReactNode}) {
  const {host} = useApp();
  const appStore = useAppStore();
  const [store] = useState(() => injectEditorStore(appStore));
  const [checker] = useState(() => createNotebookChecker({resolve: host.resolve}));
  useEffect(() => () => checker.dispose(), [checker]);
  return (
    <Provider store={store}>
      <EditorContext value={{host, checker, holds}}>{children}</EditorContext>
    </Provider>
  );
}

/*
 * Helpers.
 */

/** @throws Outside an `EditorProvider`, which every editor page sits in. */
export function useEditor() {
  const context = useContext(EditorContext);
  if (context === undefined) {
    throw new Error('An editor page rendered outside its `EditorProvider`.');
  }
  return context;
}

/** The draft page's holds, or none for a field outside one, such as in Storybook. */
export function useDraftHolds(): DraftHolds | undefined {
  return useContext(EditorContext)?.holds;
}
