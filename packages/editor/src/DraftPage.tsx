import {useQuery} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {Link} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {DraftConflict} from '#/DraftConflict.tsx';
import {createDraftFollow} from '#/draftFollow.ts';
import type {DraftFollow} from '#/draftFollow.ts';
import {createDraftReplacement} from '#/draftReplacement.ts';
import {computeOpeningState, createDraftSaver} from '#/draftSaver.ts';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {EditorProvider, useEditor} from '#/EditorProvider.tsx';
import {downloadNotebookText} from '#/lib/notebookDownload.ts';
import {NotebookView} from '#/NotebookView.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {saveStateChanged, selectSaveState, sessionClosed} from '#/state/draft.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import type {PageFrameProps} from '#/types/chrome.ts';
import type {DraftActionApi, DraftNotebookAccess} from '#/types/draftActions.ts';
import type {NotebookOpening, NotebookStore} from '#/types/host.ts';
import {NOTEBOOK_DOWNLOAD_ACTION_ID} from '#/useNotebookDownload.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** What an open editor offers its session's follow: whether it holds anything unsaved, and how to follow. */
type FollowingEditor = {
  readonly readVersion: () => string;
  readonly checkIsSettled: () => boolean;
  readonly checkHasUnsavedText: () => boolean;
  readonly follow: () => Promise<void>;
};

/** What an editor gets from its session: how to install a newer version, and how to join the follow. */
type DraftSessionLink = {
  readonly install: (next: NotebookOpening) => void;
  readonly following: DraftFollowing;
};

/** How an editor joins its session's follow, and drops a follow waiting to happen when the person types. */
type DraftFollowing = {
  readonly register: (editor: FollowingEditor) => () => void;
  readonly cancel: () => void;
};

/*
 * Constants.
 */

const NOT_FOUND = 'not-found';

/*
 * Components.
 */

/** A notebook's editor, kept in `store`, which defaults to `host.store`. */
export function DraftPage({id, store: providedStore}: {id: string; store?: NotebookStore}) {
  const {host} = useApp();
  const store = providedStore ?? host.store;
  const pageId = useId();
  const [owner, setOwner] = useState(() => ({store, revision: 0}));
  if (owner.store !== store) {
    setOwner({store, revision: owner.revision + 1});
  }
  return (
    <EditorProvider key={owner.revision}>
      <DraftPageContent id={id} store={store} pageId={pageId} ownerRevision={owner.revision} />
    </EditorProvider>
  );
}

function DraftPageContent({
  id,
  store,
  pageId,
  ownerRevision
}: {
  id: string;
  store: NotebookStore;
  pageId: string;
  ownerRevision: number;
}) {
  const {host} = useEditor();
  const opening = useQuery({
    queryKey: computeOpeningKey(id, pageId, ownerRevision),
    // A query's data can't be `undefined`, so a notebook that isn't there is said with its own value.
    queryFn: async () => (await store.open(id)) ?? NOT_FOUND,
    // The editor owns the text once it's open, so the opening is never fetched again behind it. It's
    // dropped once the editor closes, so opening the notebook again reads what was saved since.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false
  });
  if (opening.isPending) {
    return (
      <PageFrame title="Opening notebook">
        <p className={pageNote}>Opening the notebook…</p>
      </PageFrame>
    );
  }
  if (opening.isError) {
    return (
      <PageFrame title="Couldn’t open notebook">
        <p className={pageNote} role="alert">
          {opening.error.message}
        </p>
      </PageFrame>
    );
  }
  if (opening.data === NOT_FOUND) {
    const NotFound = host.slots?.draftNotFound;
    return (
      <PageFrame title="Notebook not found">
        {NotFound === undefined ? (
          <div className={pageNote}>
            <h1 className={title}>This notebook isn’t here</h1>
            <p>
              It may have been deleted, or kept in another browser.{' '}
              <Link href={host.paths.home}>Go home</Link>
            </p>
          </div>
        ) : (
          <NotFound notebookId={id} store={store} />
        )}
      </PageFrame>
    );
  }
  // A new opening, of another notebook or of this one afresh, is a new editor with its own saves.
  return (
    <DraftSession key={`${opening.data.id}:${opening.dataUpdatedAt}`} opening={opening.data} store={store} />
  );
}

/**
 * One notebook's editing, across every install of a newer version into it. It follows someone else's
 * saves, which outlive each install's editor, so a notice heard mid-follow is never lost.
 */
function DraftSession({opening, store}: {opening: NotebookOpening; store: NotebookStore}) {
  const [current, setCurrent] = useState({opening, revision: 0});
  // The editor showing now, whose saver holds the version it shows, and the follow it registers with.
  const shownRef = useRef<{editor: FollowingEditor | undefined; follow: DraftFollow | undefined}>({
    editor: undefined,
    follow: undefined
  });
  const install = (next: NotebookOpening): void => {
    setCurrent(previous => ({opening: next, revision: previous.revision + 1}));
  };
  useEffect(() => {
    const shown = shownRef.current;
    const follow = createDraftFollow({
      notebookId: opening.id,
      // Before the first editor opens, the session's own opening is the version shown.
      readVersion: () => shown.editor?.readVersion() ?? opening.version,
      checkIsOpen: () => shown.editor !== undefined,
      checkIsSettled: () => shown.editor?.checkIsSettled() === true,
      checkHasUnsavedText: () => shown.editor?.checkHasUnsavedText() === true,
      checkIsVisible: () => document.visibilityState === 'visible',
      listenForVisible,
      follow: async () => shown.editor?.follow()
    });
    shown.follow = follow;
    const unsubscribe = store.subscribe(change => follow.hear(change));
    return () => {
      unsubscribe();
      follow.stop();
      shown.follow = undefined;
    };
  }, [store, opening.id, opening.version]);
  const [following] = useState<DraftFollowing>(() => ({
    register: editor => {
      shownRef.current.editor = editor;
      shownRef.current.follow?.resume();
      return () => {
        if (shownRef.current.editor === editor) {
          shownRef.current.editor = undefined;
        }
      };
    },
    cancel: () => shownRef.current.follow?.cancel()
  }));
  return (
    <DraftEditor
      key={current.revision}
      opening={current.opening}
      store={store}
      session={{install, following}}
    />
  );
}

function DraftEditor({
  opening,
  store,
  session
}: {
  opening: NotebookOpening;
  store: NotebookStore;
  session: DraftSessionLink;
}) {
  const read = readNotebookFile(opening.text);
  if (read.notebook === undefined) {
    return (
      <PageFrame title="Couldn’t open notebook">
        <div className={pageNote}>
          <h1 className={title}>This notebook can’t be opened</h1>
          <p>Its file doesn’t read: {read.problems[0].code}.</p>
        </div>
      </PageFrame>
    );
  }
  return <DraftNotebook opening={opening} store={store} notebook={read.notebook} session={session} />;
}

function DraftNotebook({
  opening,
  store,
  notebook,
  session: {install, following}
}: {
  opening: NotebookOpening;
  store: NotebookStore;
  notebook: Notebook;
  session: DraftSessionLink;
}) {
  const {drafts, host} = useApp();
  const Notice = host.slots?.draftNotice;
  const dispatch = useEditorDispatch();
  // This editor's own name for its saves, since the same notebook can open afresh in one store.
  const session = useId();
  const saveState =
    useEditorSelector(state => selectSaveState(state, session)) ?? computeOpeningState(opening);
  // Saves still on their way when the editor closes land with no editor to show them, and say nothing.
  // React may close and reopen the effect, as its strict mode does, so each setup opens it again.
  const [saver] = useState(() => {
    const presence = {isOpen: false};
    const checkIsCurrent = (): boolean => presence.isOpen;
    const created = createDraftSaver(
      store,
      opening,
      state => dispatch(saveStateChanged({session, state})),
      checkIsCurrent
    );
    return {
      ...created,
      store,
      notebookId: opening.id,
      checkIsCurrent,
      open: () => {
        presence.isOpen = true;
      },
      close: () => {
        presence.isOpen = false;
      }
    };
  });
  const [replaceSaved] = useState(() =>
    createDraftReplacement({
      saver,
      store,
      opening,
      checkIsCurrent: saver.checkIsCurrent,
      install
    })
  );
  const [replacementProblem, setReplacementProblem] = useState<string | undefined>();

  const leave = useEffectEvent(() => saver.leave());
  useEffect(() => {
    const unregister = drafts.register(saver.store, saver.notebookId, saver.discard);
    // A follow takes whatever version is newest, through the same guard Take theirs uses.
    const unfollow = following.register({
      readVersion: saver.readVersion,
      checkIsSettled: saver.checkIsSettled,
      checkHasUnsavedText: saver.checkHasUnsavedText,
      follow: () => replaceSaved(() => readSavedVersion(saver.store, saver.notebookId))
    });
    saver.open();
    const unsubscribeCreation = saver.start();
    // A phone can end a tab it put in the background without a `pagehide`, so going out of sight keeps
    // the latest edit too.
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        leave();
      }
    };
    const onPageHide = (): void => leave();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      unsubscribeCreation?.();
      unfollow();
      leave();
      unregister();
      saver.close();
      dispatch(sessionClosed(session));
    };
  }, [drafts, saver, dispatch, session, following, replaceSaved]);
  // Typing drops a follow waiting to happen, so the person's text always wins.
  const edit = (read: () => Notebook): void => {
    following.cancel();
    saver.edit(() => writeNotebookFile(read()));
  };
  const takeTheirs = (): void => {
    if (saveState.kind !== 'conflict') {
      return;
    }
    setReplacementProblem(undefined);
    void replaceSaved(() => readSavedVersion(store, opening.id)).catch(error => {
      if (saver.checkIsCurrent()) {
        setReplacementProblem(error instanceof Error ? error.message : String(error));
      }
    });
  };
  return (
    <NotebookView
      notebookId={opening.id}
      notebookStore={store}
      notebook={notebook}
      renderFrame={(frame, access) =>
        renderDraftFrame(frame, access, {
          id: opening.id,
          store,
          drafting: {save: saver.save, readSaved: saver.readSavedSnapshot, replaceSaved}
        })
      }
      notices={
        <>
          {Notice !== undefined && <Notice notebookId={opening.id} store={store} />}
          {saveState.kind === 'conflict' && (
            <DraftConflict
              problem={saveState.problem}
              onKeepMine={() => void saver.keepMine()}
              onDownloadMine={() => {
                const text = saver.readText();
                if (text !== undefined) {
                  downloadNotebookText(text, notebook.title);
                }
              }}
              onTakeTheirs={takeTheirs}
            />
          )}
          {saveState.kind === 'failed' && (
            <p className={saveProblem} role="alert">
              {saveState.retry === 'later'
                ? `This notebook couldn’t be saved: ${saveState.message} Your edits stay on this page, and Typerion tries again shortly.`
                : saveState.message}
            </p>
          )}
          {replacementProblem !== undefined && (
            <p className={saveProblem} role="alert">
              {replacementProblem}
            </p>
          )}
        </>
      }
      onEdit={edit}
    />
  );
}

function DraftFrame({frame, api, store}: {frame: PageFrameProps; api: DraftActionApi; store: NotebookStore}) {
  const {host} = useEditor();
  const {drafts} = useApp();
  const connection = useRef<ReturnType<typeof drafts.connectAccess> | undefined>(undefined);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  useLayoutEffect(() => {
    const owned = drafts.connectAccess(store, api.notebookId);
    connection.current = owned;
    return () => {
      owned.close();
      connection.current = undefined;
    };
  }, [drafts, store, api.notebookId]);
  useLayoutEffect(() => {
    connection.current?.update(api);
  }, [api]);
  const Panel = host.slots?.draftPanel;
  const openPanel = (): void => {
    if (Panel === undefined) {
      throw new Error('This draft has no panel to open.');
    }
    setIsPanelOpen(true);
  };
  const closePanel = (): void => {
    setIsPanelOpen(false);
  };
  const action = host.slots?.draftAction?.(api, openPanel);
  const page = <PageFrame {...frame} primary={action ?? frame.primary} />;
  if (Panel === undefined) {
    return page;
  }
  return (
    <div className={draftFrame}>
      <div className={draftMain}>{page}</div>
      <Panel api={api} isOpen={isPanelOpen} onOpen={openPanel} onClose={closePanel} />
    </div>
  );
}

/*
 * Styles.
 */

const pageNote = css({fontSize: 'note', color: 'text.muted'});

const title = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const saveProblem = css({fontSize: 'note', color: 'danger'});

const draftFrame = css({display: 'flex', alignItems: 'flex-start', minWidth: 'none'});
const draftMain = css({flex: '1', minWidth: 'none'});

/*
 * Helpers.
 */

function computeOpeningKey(
  id: string,
  pageId: string,
  ownerRevision: number
): readonly ['notebook', string, string, number] {
  return ['notebook', id, pageId, ownerRevision];
}

/**
 * A draft's frame: its title menu with the notebook's download in it, and, once the notebook's own access
 * is there, the draft's actions beside it.
 */
function renderDraftFrame(
  frame: PageFrameProps,
  access: DraftNotebookAccess | undefined,
  draft: {
    readonly id: string;
    readonly store: NotebookStore;
    readonly drafting: Pick<DraftActionApi, 'save' | 'readSaved' | 'replaceSaved'>;
  }
): ReactNode {
  const api = access === undefined ? undefined : {...access, ...draft.drafting};
  const download = frame.actions?.find(action => action.id === NOTEBOOK_DOWNLOAD_ACTION_ID);
  const draftFrame = {
    ...frame,
    actions: frame.actions?.filter(action => action.id !== NOTEBOOK_DOWNLOAD_ACTION_ID),
    titleMenu: (
      <DraftTitleMenu
        id={draft.id}
        title={frame.title}
        store={draft.store}
        download={download}
        access={api}
      />
    )
  };
  if (api === undefined) {
    return <PageFrame {...draftFrame} />;
  }
  return <DraftFrame frame={draftFrame} api={api} store={draft.store} />;
}

/** @sideEffect Listens for the tab becoming visible. */
function listenForVisible(listener: () => void): () => void {
  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') {
      listener();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  return () => document.removeEventListener('visibilitychange', onVisibility);
}

/** @sideEffect Reads the store's saved notebook. */
async function readSavedVersion(store: NotebookStore, id: string): Promise<{readonly version: string}> {
  const saved = await store.readSaved(id);
  if (saved === undefined) {
    throw new Error('The saved notebook is no longer available.');
  }
  return {version: saved.version};
}
