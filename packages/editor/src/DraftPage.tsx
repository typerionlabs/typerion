import {useQuery} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {Button, ButtonLink, Notice} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode, RefObject} from 'react';
import {flushSync} from 'react-dom';

import {useApp} from '#/AppProvider.tsx';
import {DraftConflict} from '#/DraftConflict.tsx';
import {createDraftFollow} from '#/draftFollow.ts';
import type {DraftFollow} from '#/draftFollow.ts';
import {createDraftReplacement} from '#/draftReplacement.ts';
import {computeOpeningState, createDraftSaver} from '#/draftSaver.ts';
import type {DraftSaver, SaveState} from '#/draftSaver.ts';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {EditorProvider, useEditor} from '#/EditorProvider.tsx';
import {createDraftHolds} from '#/lib/draftText.ts';
import type {DraftHolds} from '#/lib/draftText.ts';
import {downloadNotebookText} from '#/lib/notebookDownload.ts';
import {reloadPage} from '#/lib/pageReload.ts';
import {holdTyping} from '#/lib/typingRegion.ts';
import {NotebookView} from '#/NotebookView.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {SaveStatus, useSaveAnnouncement} from '#/SaveStatus.tsx';
import {saveStateChanged, selectSaveState, sessionClosed} from '#/state/draft.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import {retryUnlessRefused} from '#/storeRefusal.ts';
import type {PageFrameProps} from '#/types/chrome.ts';
import type {DraftActionApi, DraftNotebookAccess, NotebookRestore} from '#/types/draftActions.ts';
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

/**
 * What an editor gets from its session: how to install a newer version, how to join the follow, and what
 * of the reader's place it restores as it opens.
 */
type DraftSessionLink = {
  /** Reopens the editor on `next`, restoring the reader's place when `restore` says where it was. */
  readonly install: (next: NotebookOpening, restore?: NotebookRestore) => void;
  readonly following: DraftFollowing;
  readonly restore: NotebookRestore | undefined;
  /** The drafts the page's fields hold, which keep the editor from settling. */
  readonly holds: DraftHolds | undefined;
};

// How an editor installs a newer version: the notebook's own access once its frame has it, what the next
// rebuild restores while `rebuild` runs, and `takeEdits`, which passes on the person's edits but not an
// install's, whose text the saver takes whole once it's done.
type DraftInstaller = {
  readonly connect: (access: DraftNotebookAccess) => () => void;
  readonly readAccess: () => DraftNotebookAccess | undefined;
  readonly rebuild: (restore: NotebookRestore, rebuild: () => Promise<void>) => Promise<void>;
  readonly readRestore: () => NotebookRestore | undefined;
  readonly apply: <T>(install: () => T) => T;
  readonly takeEdits: (edit: (read: () => Notebook) => void) => (read: () => Notebook) => void;
};

type DraftFollowWork = {
  readonly saver: DraftSaver & {readonly checkIsCurrent: () => boolean};
  readonly store: NotebookStore;
  readonly notebookId: string;
  readonly installer: DraftInstaller;
  readonly replaceSaved: DraftActionApi['replaceSaved'];
  readonly holds: DraftHolds | undefined;
  /** Stops the editor after an install fails partway: its saver for good, and typing at once. */
  readonly stop: () => void;
};

/** An install that threw partway, and the person's place in the notebook when it did. */
type FailedInstall = {readonly kind: 'failed'; readonly restore: NotebookRestore};

/** How an editor joins its session's follow, and drops a follow waiting to happen when the person types. */
type DraftFollowing = {
  readonly register: (editor: FollowingEditor) => () => void;
  readonly cancel: () => void;
};

/*
 * Constants.
 */

const NOT_FOUND = 'not-found';

const INSTALL_FAILED = "This page couldn't take in a change made elsewhere. Your edits are saved.";

/*
 * Components.
 */

/** A notebook's editor, kept in `store`, which defaults to `host.store`. */
export function DraftPage({id, store: providedStore}: {id: string; store?: NotebookStore}) {
  const {host} = useApp();
  const store = providedStore ?? host.store;
  const pageId = useId();
  // The drafts this page's fields hold, which a newer saved version waits for.
  const [holds] = useState(createDraftHolds);
  const [owner, setOwner] = useState(() => ({store, revision: 0}));
  if (owner.store !== store) {
    setOwner({store, revision: owner.revision + 1});
  }
  return (
    <EditorProvider key={owner.revision} holds={holds}>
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
  const {host, holds} = useEditor();
  const opening = useQuery({
    queryKey: computeOpeningKey(id, pageId, ownerRevision),
    // A query's data can't be `undefined`, so a notebook that isn't there is said with its own value.
    queryFn: async () => (await store.open(id)) ?? NOT_FOUND,
    // The editor owns the text once it's open, so the opening is never fetched again behind it. It's
    // dropped once the editor closes, so opening the notebook again reads what was saved since.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: retryUnlessRefused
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
      <PageFrame title="Not found">
        {NotFound === undefined ? (
          <div className={pageNote}>
            <h1 className={title}>This notebook doesn't exist</h1>
            <p>It may have been deleted, or kept in another browser.</p>
            <p>
              <ButtonLink href={host.paths.home}>Back to the home page</ButtonLink>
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
    <DraftSession
      key={`${opening.data.id}:${opening.dataUpdatedAt}`}
      opening={opening.data}
      store={store}
      holds={holds}
    />
  );
}

/**
 * One notebook's editing, across every install of a newer version into it. It follows someone else's
 * saves, which outlive each install's editor, so a notice heard mid-follow is never lost.
 */
function DraftSession({
  opening,
  store,
  holds
}: {
  opening: NotebookOpening;
  store: NotebookStore;
  holds: DraftHolds | undefined;
}) {
  const [current, setCurrent] = useState<{
    readonly opening: NotebookOpening;
    readonly revision: number;
    readonly restore: NotebookRestore | undefined;
  }>({opening, revision: 0, restore: undefined});
  // The editor showing now, whose saver holds the version it shows, and the follow it registers with.
  const shownRef = useRef<{editor: FollowingEditor | undefined; follow: DraftFollow | undefined}>({
    editor: undefined,
    follow: undefined
  });
  const install = (next: NotebookOpening, restore?: NotebookRestore): void => {
    setCurrent(previous => ({opening: next, revision: previous.revision + 1, restore}));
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
      session={{install, following, restore: current.restore, holds}}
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
          <h1 className={title}>This notebook can't be opened</h1>
          <p>
            Its file can't be read at line {read.problems[0].line}. {read.problems[0].message}
          </p>
          {opening.text !== '' && (
            <p>
              <Button onPress={() => downloadNotebookText(opening.text, readKeptTitle(store, opening.id))}>
                Download .typerion.md
              </Button>
            </p>
          )}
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
  session: {install, following, restore, holds}
}: {
  opening: NotebookOpening;
  store: NotebookStore;
  notebook: Notebook;
  session: DraftSessionLink;
}) {
  const {drafts} = useApp();
  const dispatch = useEditorDispatch();
  // This editor's own name for its saves, since the same notebook can open afresh in one store.
  const session = useId();
  const saveState =
    useEditorSelector(state => selectSaveState(state, session)) ?? computeOpeningState(opening);
  const [confirmedAt, setConfirmedAt] = useState<number | undefined>(undefined);
  useSaveAnnouncement(saveState);
  // Saves still on their way when the editor closes land with no editor to show them, and say nothing.
  // React may close and reopen the effect, as its strict mode does, so each setup opens it again.
  const [saver] = useState(() => {
    const presence = {isOpen: false};
    const checkIsCurrent = (): boolean => presence.isOpen;
    // Only a save going, or failing, and then kept is a save that landed. A state shown again on
    // resume is not.
    const reported: {kind: SaveState['kind'] | undefined} = {kind: undefined};
    const created = createDraftSaver(
      store,
      opening,
      state => {
        if (state.kind === 'saved' && (reported.kind === 'saving' || reported.kind === 'failed')) {
          setConfirmedAt(Date.now());
        }
        reported.kind = state.kind;
        dispatch(saveStateChanged({session, state}));
      },
      checkIsCurrent,
      {holds}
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
  const [{installer, replaceSaved}] = useState(() => {
    const created = createDraftInstaller();
    return {
      installer: created,
      replaceSaved: createDraftReplacement({
        saver,
        store,
        opening,
        checkIsCurrent: saver.checkIsCurrent,
        install: next => install(next, created.readRestore())
      })
    };
  });
  const [replacementProblem, setReplacementProblem] = useState<string | undefined>();

  const notebookRef = useRef<HTMLDivElement>(null);
  const reloadRef = useRef<HTMLButtonElement>(null);
  const [installOutcome, setInstallOutcome] = useState<'working' | 'failed'>('working');
  const leave = useEffectEvent(() => saver.leave());
  useEffect(() => {
    const unregister = drafts.register(saver.store, saver.notebookId, saver.discard);
    // A follow takes whatever version is newest, in place, or through the same guard Take theirs uses.
    const unfollow = following.register({
      readVersion: saver.readVersion,
      checkIsSettled: saver.checkIsSettled,
      checkHasUnsavedText: saver.checkHasUnsavedText,
      follow: () =>
        followSavedVersion({
          saver,
          store: saver.store,
          notebookId: saver.notebookId,
          installer,
          replaceSaved,
          holds,
          stop: () => stopFailedInstall(saver, notebookRef, reloadRef, setInstallOutcome)
        })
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
  }, [drafts, saver, dispatch, session, following, replaceSaved, installer, holds]);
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
    <div ref={notebookRef} className={contents}>
      <NotebookView
        notebookId={opening.id}
        notebookStore={store}
        readOpeningVersion={saver.readVersion}
        notebook={notebook}
        restore={restore}
        renderFrame={(frame, access) =>
          renderDraftFrame(frame, access, {
            id: opening.id,
            store,
            drafting: {save: saver.save, readSaved: saver.readSavedSnapshot, replaceSaved},
            installer,
            status: (
              <SaveStatus
                saveState={saveState}
                notebookId={opening.id}
                store={store}
                confirmedAt={confirmedAt}
              />
            )
          })
        }
        notices={
          <DraftNotices
            notebookId={opening.id}
            store={store}
            installOutcome={installOutcome}
            reloadRef={reloadRef}
            saveState={saveState}
            saver={saver}
            title={notebook.title}
            onTakeTheirs={takeTheirs}
            replacementProblem={replacementProblem}
          />
        }
        onEdit={installer.takeEdits(edit)}
      />
    </div>
  );
}

/** The draft's notices above its notebook: the host's, a failed install, a conflict, a refusal. */
function DraftNotices({
  notebookId,
  store,
  installOutcome,
  reloadRef,
  saveState,
  saver,
  title,
  onTakeTheirs,
  replacementProblem
}: {
  notebookId: string;
  store: NotebookStore;
  installOutcome: 'working' | 'failed';
  reloadRef: RefObject<HTMLButtonElement | null>;
  saveState: SaveState;
  saver: DraftSaver;
  title: string;
  onTakeTheirs: () => void;
  replacementProblem: string | undefined;
}) {
  const HostNotice = useApp().host.slots?.draftNotice;
  return (
    <>
      {HostNotice !== undefined && <HostNotice notebookId={notebookId} store={store} />}
      {installOutcome === 'failed' && <FailedInstallNotice reloadRef={reloadRef} />}
      {saveState.kind === 'conflict' && (
        <DraftConflict
          problem={saveState.problem}
          onKeepMine={() => void saver.keepMine()}
          onDownloadMine={() => {
            const text = saver.readText();
            if (text !== undefined) {
              downloadNotebookText(text, title);
            }
          }}
          onTakeTheirs={onTakeTheirs}
        />
      )}
      {replacementProblem !== undefined && (
        <p className={saveProblem} role="alert">
          {replacementProblem}
        </p>
      )}
    </>
  );
}

/** Says the page can't go on with the notebook it shows, and offers the reload that can. */
function FailedInstallNotice({reloadRef}: {reloadRef: RefObject<HTMLButtonElement | null>}) {
  return (
    <Notice
      role="alert"
      actions={
        <Button ref={reloadRef} variant="secondary" onPress={reloadPage}>
          Reload page
        </Button>
      }
    >
      <p>{INSTALL_FAILED}</p>
    </Notice>
  );
}

function DraftFrame({
  frame,
  api,
  store,
  installer
}: {
  frame: PageFrameProps;
  api: DraftActionApi;
  store: NotebookStore;
  installer: DraftInstaller;
}) {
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
  useLayoutEffect(() => installer.connect(api), [api, installer]);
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
  const beside =
    Panel === undefined ? undefined : (
      <Panel api={api} isOpen={isPanelOpen} onOpen={openPanel} onClose={closePanel} />
    );
  return <PageFrame {...frame} primary={action ?? frame.primary} beside={beside} />;
}

/*
 * Styles.
 */

const pageNote = css({fontSize: 'note', color: 'text.muted'});

const title = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const saveProblem = css({fontSize: 'note', color: 'danger'});

/** A box for a ref, which leaves the page's layout as it was. */
const contents = css({display: 'contents'});

/*
 * Helpers.
 */

/**
 * Stops an editor whose install failed partway, so the notebook it shows, half one version and half
 * another, is never typed into or kept. It all happens in the throw's task: the saver stops, typing is
 * held, the alert renders, and focus held in the notebook moves to the alert's reload.
 * @sideEffect Stops `saver`, makes the notebook's typing regions inert, renders the alert and moves focus.
 */
function stopFailedInstall(
  saver: DraftSaver,
  notebookRef: RefObject<HTMLElement | null>,
  reloadRef: RefObject<HTMLElement | null>,
  setOutcome: (outcome: 'failed') => void
): void {
  saver.stop();
  if (notebookRef.current === null) {
    throw new Error('The draft page holds no notebook to stop.');
  }
  const focus = holdTyping(notebookRef.current);
  flushSync(() => setOutcome('failed'));
  if (focus === 'focus-held') {
    reloadRef.current?.focus();
  }
}

/** The title the list kept for a draft, since a text that doesn't read can't name its own. */
function readKeptTitle(store: NotebookStore, id: string): string {
  return store.readKeptList().find(summary => summary.id === id)?.title ?? '';
}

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
    readonly installer: DraftInstaller;
    readonly status: ReactNode;
  }
): ReactNode {
  const api = access === undefined ? undefined : {...access, ...draft.drafting};
  const download = frame.actions?.find(action => action.id === NOTEBOOK_DOWNLOAD_ACTION_ID);
  const draftFrame = {
    ...frame,
    actions: frame.actions?.filter(action => action.id !== NOTEBOOK_DOWNLOAD_ACTION_ID),
    status: draft.status,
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
  return <DraftFrame frame={draftFrame} api={api} store={draft.store} installer={draft.installer} />;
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

/**
 * Follows to the newest saved version: in place, through the notebook's own access, or, for a version the
 * open notebook can't take or before it has an access, through the guarded replacement, which restores
 * the reader's place.
 * @sideEffect Installs a newer version into the open editor.
 */
async function followSavedVersion(work: DraftFollowWork): Promise<void> {
  const outcome = await installInPlace(work);
  if (outcome === 'installed' || outcome === 'left') {
    return;
  }
  const {installer} = work;
  const failedRestore = outcome === 'rebuild' ? undefined : outcome.restore;
  // Before the notebook has an access, only the page's scroll is known.
  const restore = failedRestore ??
    installer.readAccess()?.readRestore() ?? {scrollY: window.scrollY, mode: 'edit'};
  await installer.rebuild(restore, () =>
    work.replaceSaved(() => readSavedVersion(work.store, work.notebookId))
  );
}

/**
 * Applies the newest saved version to the open notebook, and settles the saver there, unless it answers
 * `rebuild`. It leaves the editor as it is for a version it already shows or a file that doesn't read,
 * and an edit landing or a draft opening meanwhile stops it, so the person's text stays as typed.
 * @sideEffect Suspends the saver while it reads and installs.
 */
async function installInPlace({
  saver,
  store,
  notebookId,
  installer,
  holds,
  stop
}: DraftFollowWork): Promise<'installed' | 'left' | 'rebuild' | FailedInstall> {
  if (installer.readAccess() === undefined) {
    return 'rebuild';
  }
  const revision = saver.readRevision();
  const checkUnchanged = (): void => {
    if (!saver.checkIsCurrent() || saver.readRevision() !== revision || (holds?.count() ?? 0) > 0) {
      throw new Error('The draft changed during the follow.');
    }
  };
  await saver.suspend();
  try {
    checkUnchanged();
    const saved = await store.readSaved(notebookId);
    checkUnchanged();
    if (saved === undefined) {
      throw new Error('The saved notebook is no longer available.');
    }
    const read = readNotebookFile(saved.savedText);
    if (read.notebook === undefined || saved.version === saver.readVersion()) {
      return 'left';
    }
    const notebook = read.notebook;
    const access = installer.readAccess();
    if (access === undefined) {
      return 'rebuild';
    }
    const applied = applyOrRebuild(installer, access, notebook, stop);
    if (applied !== 'applied') {
      return applied;
    }
    saver.markInstalled(saved.version, writeNotebookFile(read.notebook));
    return 'installed';
  } finally {
    if (saver.checkIsCurrent()) {
      saver.resume();
    }
  }
}

/**
 * Applies `notebook` in place, or answers `rebuild`. An install that throws partway leaves the notebook
 * half changed, so it stops the editor before anything can yield, and only a rebuild from the saved
 * version puts it right. It reads the person's place first, since the stop moves focus to the alert.
 * @sideEffect Edits the open notebook, and stops the editor when that fails.
 */
function applyOrRebuild(
  installer: DraftInstaller,
  access: DraftNotebookAccess,
  notebook: Notebook,
  stop: () => void
): 'applied' | 'rebuild' | FailedInstall {
  try {
    return installer.apply(() => access.applySaved(notebook));
  } catch (error) {
    console.error(
      'A newer saved version could not be installed in place, so the notebook reopens on it.',
      error
    );
    const restore = access.readRestore();
    stop();
    return {kind: 'failed', restore};
  }
}

/** @sideEffect The returned installer holds the notebook's access and what a rebuild restores. */
function createDraftInstaller(): DraftInstaller {
  const state: {
    access: DraftNotebookAccess | undefined;
    restore: NotebookRestore | undefined;
    isInstalling: boolean;
  } = {access: undefined, restore: undefined, isInstalling: false};
  return {
    connect: access => {
      state.access = access;
      return () => {
        if (state.access === access) {
          state.access = undefined;
        }
      };
    },
    readAccess: () => state.access,
    rebuild: async (restore, rebuild) => {
      state.restore = restore;
      try {
        await rebuild();
      } finally {
        state.restore = undefined;
      }
    },
    readRestore: () => state.restore,
    apply: install => {
      state.isInstalling = true;
      try {
        return install();
      } finally {
        state.isInstalling = false;
      }
    },
    takeEdits: edit => read => {
      if (!state.isInstalling) {
        edit(read);
      }
    }
  };
}

/** @sideEffect Reads the store's saved notebook. */
async function readSavedVersion(store: NotebookStore, id: string): Promise<{readonly version: string}> {
  const saved = await store.readSaved(id);
  if (saved === undefined) {
    throw new Error('The saved notebook is no longer available.');
  }
  return {version: saved.version};
}
