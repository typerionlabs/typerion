import {useQuery} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {isDataCell, isTextCell} from '@typerionlabs/format/languages';
import {computeNotebookText} from '@typerionlabs/format/notebook-text';
import {parseBibtex} from '@typerionlabs/format/references';
import {
  AlertNotice,
  Button,
  ButtonLink,
  packageGlyph,
  useIsHydrated,
  useIsSidePanelSheet
} from '@typerionlabs/ui';
import {historyGlyph} from '@typerionlabs/ui/history-glyph';
import {
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react';
import type {ReactNode, RefObject} from 'react';
import {createPortal, flushSync} from 'react-dom';

import {useApp} from '#/AppProvider.tsx';
import {loadDataGrid} from '#/DataCellBody.tsx';
import {DependenciesPanel, useDependencies} from '#/DependenciesPanel.tsx';
import {DraftConflict} from '#/DraftConflict.tsx';
import {computeFollowAuthor, createDraftFollow} from '#/draftFollow.ts';
import type {DraftFollow, FollowOutcome} from '#/draftFollow.ts';
import {DraftPending} from '#/DraftPending.tsx';
import {captureReplacedDraft, createDraftReplacement} from '#/draftReplacement.ts';
import {
  computeOpeningState,
  createDraftSaver,
  INACTIVE_DRAFT,
  reportVersionCaptureError
} from '#/draftSaver.ts';
import type {DraftSaver, SaveState} from '#/draftSaver.ts';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {EditorPlaceProvider} from '#/EditorPlaceProvider.tsx';
import {EditorProvider, useEditor} from '#/EditorProvider.tsx';
import {HistoryContext, HistoryMount, HistoryPanel} from '#/HistoryPanel.tsx';
import type {HistorySurface} from '#/HistoryPanel.tsx';
import {computeCarriedRun, loadCarriedResults, readKnownCarriedResults} from '#/lib/carriedResults.ts';
import type {CarriedResults, CarriedRun} from '#/lib/carriedResults.ts';
import {recordDraftCells} from '#/lib/draftCells.ts';
import {computeDraftHeadingKey} from '#/lib/draftHeading.ts';
import {createDraftHolds} from '#/lib/draftText.ts';
import type {DraftHolds} from '#/lib/draftText.ts';
import {readFreshNotebookOpening, readFreshNotebookText} from '#/lib/freshNotebooks.ts';
import {waitForInstallOutcome} from '#/lib/installOutcome.ts';
import {downloadNotebookText} from '#/lib/notebookDownload.ts';
import {reloadPage} from '#/lib/pageReload.ts';
import {findLargestDataCell, SizeRefusalContext} from '#/lib/sizeRefusal.ts';
import type {SizeRefusal} from '#/lib/sizeRefusal.ts';
import {holdTyping} from '#/lib/typingRegion.ts';
import {NotebookView} from '#/NotebookView.tsx';
import type {NotebookEditKind} from '#/NotebookView.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {PageHeading} from '#/PageHeading.tsx';
import {prepareArticleText} from '#/readerPreparation.ts';
import {SaveStatus, useSaveAnnouncement} from '#/SaveStatus.tsx';
import {ShellContext} from '#/shellContext.ts';
import {notebookCreationEnded, selectIsLeavingNotebook, selectNotebookCreation} from '#/state/chrome.ts';
import {draftPanelChanged, selectDraftPanel} from '#/state/dependencies.ts';
import {saveStateChanged, selectSaveState, sessionClosed} from '#/state/draft.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import {retryUnlessRefused} from '#/storeRefusal.ts';
import type {PageAction, PageFrameProps} from '#/types/chrome.ts';
import type {DraftActionApi, DraftNotebookAccess, NotebookRestore} from '#/types/draftActions.ts';
import type {ChangeAuthor, NotebookChange, NotebookOpening, NotebookStore} from '#/types/host.ts';
import type {ArticleText} from '#/types/reader.ts';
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
  readonly follow: (heard: NotebookChange) => Promise<FollowOutcome>;
};

/** A notebook as its editor opens it: as read, its prepared prose, and the results it carried as a copy. */
type DraftOpened = {
  readonly notebook: Notebook;
  readonly text: ArticleText;
  readonly carried: CarriedResults | undefined;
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
  readonly editorPlaceKey: string | undefined;
};

type NotebookEdit = (read: () => Notebook, change?: NotebookEditKind) => void;

// How an editor installs a newer version: the notebook's own access once its frame has it, what the next
// rebuild restores while `rebuild` runs, and `takeEdits`, which passes on the person's edits but not an
// install's, whose text the saver takes whole once it's done.
type DraftInstaller = {
  readonly connect: (access: DraftNotebookAccess) => () => void;
  readonly readAccess: () => DraftNotebookAccess | undefined;
  readonly rebuild: (restore: NotebookRestore, rebuild: () => Promise<void>) => Promise<void>;
  readonly readRestore: () => NotebookRestore | undefined;
  readonly apply: <T>(install: () => T) => T;
  readonly takeEdits: (edit: NotebookEdit) => NotebookEdit;
};

type DraftFollowWork = {
  /** The newest notice heard, whose author the install credits when it reads that very version. */
  readonly heard: NotebookChange;
  readonly saver: DraftSaver & {readonly checkIsCurrent: () => boolean};
  readonly store: NotebookStore;
  readonly notebookId: string;
  readonly installer: DraftInstaller;
  readonly replaceSaved: DraftActionApi['replaceSaved'];
  readonly holds: DraftHolds | undefined;
  /** Stops the editor after an install fails partway: its saver for good, and typing at once. */
  readonly stop: () => void;
  /** Says the page can't go on, once the rebuild after a failed install was refused. */
  readonly refuse: () => void;
};

/** Whether the last install took, the page waits on a rebuild after a failed one, or can't go on. */
type InstallOutcome = 'working' | 'waiting' | 'failed';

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
const HISTORY_LABEL = 'History';

/** Run all and Dependencies leave the bar together in Preview. */
const EDIT_ONLY_ACTION_COUNT = 2;

const INSTALL_FAILED = "This page couldn't take in a change made elsewhere. Your edits are saved.";

/*
 * Components.
 */

/** A notebook's editor, kept in `store`, which defaults to `host.store`. */
export function DraftPage({
  id,
  store: providedStore,
  editorPlaceKey
}: {
  id: string;
  store?: NotebookStore;
  /** A caller-owned complete sessionStorage key. Omit it to disable remembered-place persistence. */
  editorPlaceKey?: string;
}) {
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
      <DraftPageContent
        id={id}
        store={store}
        editorPlaceKey={editorPlaceKey}
        pageId={pageId}
        ownerRevision={owner.revision}
      />
    </EditorProvider>
  );
}

function DraftPageContent({
  id,
  store,
  editorPlaceKey,
  pageId,
  ownerRevision
}: {
  id: string;
  store: NotebookStore;
  editorPlaceKey: string | undefined;
  pageId: string;
  ownerRevision: number;
}) {
  const {host, holds} = useEditor();
  const dispatch = useEditorDispatch();
  const creation = useEditorSelector(selectNotebookCreation);
  useLayoutEffect(() => {
    if (creation?.targetId === id) {
      dispatch(notebookCreationEnded(creation.requestId));
    }
  }, [creation, id, dispatch]);
  const opening = useQuery({
    queryKey: computeOpeningKey(id, pageId, ownerRevision),
    ...computeFreshOpeningOptions(readFreshNotebookOpening(store, id)),
    // A query's data can't be `undefined`, so a notebook that isn't there is said with its own value.
    queryFn: async () => (await store.open(id)) ?? NOT_FOUND,
    // The editor owns the text once it's open, so the opening is never fetched again behind it. It's
    // dropped once the editor closes, so opening the notebook again reads what was saved since.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: retryUnlessRefused
  });
  const {shouldWait, value: history} = useDraftVersions(
    store,
    id,
    pageId,
    ownerRevision,
    typeof opening.data === 'object' ? opening.data.versions : undefined
  );
  if (shouldWait) {
    return <DraftPending notebookId={id} store={store} />;
  }
  if (opening.isPending) {
    return <DraftPending notebookId={id} store={store} />;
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
            <PageHeading title="This notebook doesn't exist" lede="" />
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
    <HistoryContext value={history}>
      <DraftSession
        key={`${opening.data.id}:${opening.dataUpdatedAt}`}
        opening={opening.data}
        store={store}
        editorPlaceKey={editorPlaceKey}
        holds={holds}
      />
      <DraftHistory key={id} id={id} store={store} />
    </HistoryContext>
  );
}

function DraftHistory({id, store}: {id: string; store: NotebookStore}) {
  const history = useContext(HistoryContext);
  const api = useHistoryAccess(store, id);
  const panel = useEditorSelector(selectDraftPanel);
  const dispatch = useEditorDispatch();
  if (history?.surface === undefined) {
    return null;
  }
  return createPortal(
    <HistoryPanel
      key={`${id}:${history.visit}`}
      draft={{notebookId: id, api}}
      store={store}
      isOpen={typeof panel === 'object' && panel.kind === 'history' && panel.notebookId === id}
      onClose={() => {
        dispatch(draftPanelChanged(undefined));
        requestAnimationFrame(returnHistoryFocus);
      }}
    />,
    history.surface.element
  );
}

/**
 * One notebook's editing, across every install of a newer version into it. It follows someone else's
 * saves, which outlive each install's editor, so a notice heard mid-follow is never lost.
 */
function DraftSession({
  opening,
  store,
  editorPlaceKey,
  holds
}: {
  opening: NotebookOpening;
  store: NotebookStore;
  editorPlaceKey: string | undefined;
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
      follow: async heard => (await shown.editor?.follow(heard)) ?? 'followed'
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
      session={{install, following, restore: current.restore, holds, editorPlaceKey}}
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
  const preparationId = useId();
  const carried = useCarriedResults(opening.id);
  const prepared = useQuery({
    queryKey: ['draft-text', preparationId],
    initialData: () => readFreshNotebookText(store, opening.id) ?? readOpeningText(read.notebook),
    queryFn: async () => {
      if (read.notebook === undefined) {
        throw new Error('The notebook must be readable before preparing its text.');
      }
      const [text] = await Promise.all([
        prepareArticleText({
          cells: read.notebook.cells.map(cell => ({id: cell.name, cell})),
          references: read.notebook.references
        }),
        read.notebook.cells.some(cell => isDataCell(cell)) ? loadDataGrid() : undefined
      ]);
      return text;
    },
    enabled: read.notebook !== undefined,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false
  });
  if (read.notebook === undefined) {
    return (
      <PageFrame title="Couldn’t open notebook">
        <div className={pageNote}>
          <PageHeading title="This notebook can't be opened" lede="" />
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
  if (prepared.isPending || carried.isPending) {
    return (
      <DraftPending
        notebookId={opening.id}
        store={store}
        notebook={read.notebook}
        saveState={computeOpeningState(opening)}
      />
    );
  }
  if (prepared.isError) {
    return (
      <PageFrame title="Couldn’t open notebook">
        <p className={pageNote} role="alert">
          {prepared.error.message}
        </p>
      </PageFrame>
    );
  }
  return (
    <DraftNotebook
      opening={opening}
      store={store}
      opened={{
        notebook: read.notebook,
        text: prepared.data,
        carried: carried.data === 'none' ? undefined : carried.data
      }}
      session={session}
    />
  );
}

function DraftNotebook({
  opening,
  store,
  opened,
  session: {install, following, restore, holds, editorPlaceKey}
}: {
  opening: NotebookOpening;
  store: NotebookStore;
  opened: DraftOpened;
  session: DraftSessionLink;
}) {
  const {notebook, text: preparedText} = opened;
  const carriedRun = useCarriedRun(opened);
  const {drafts} = useApp();
  const dispatch = useEditorDispatch();
  const isLeavingNotebook = useEditorSelector(state => selectIsLeavingNotebook(state, opening.id));
  const {sizeRefusal, measureText} = useDraftSizeRefusal(opening, notebook);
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

  const {installOutcome, setInstallOutcome, notebookRef, slotRef, reloadRef} = useFailedInstall();
  useEffect(() => {
    const leave = saver.leave;
    const unregister = drafts.register(saver.store, saver.notebookId, saver.discard);
    // A follow takes whatever version is newest, in place, or through the same guard Take theirs uses.
    const unfollow = following.register({
      readVersion: saver.readVersion,
      checkIsSettled: saver.checkIsSettled,
      checkHasUnsavedText: saver.checkHasUnsavedText,
      follow: heard =>
        followSavedVersion({
          heard,
          saver,
          store: saver.store,
          notebookId: saver.notebookId,
          installer,
          replaceSaved,
          holds,
          stop: () => stopFailedInstall(saver, notebookRef, slotRef, setInstallOutcome),
          refuse: () => showFailedInstall(slotRef, reloadRef, setInstallOutcome)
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
  }, [
    drafts,
    saver,
    dispatch,
    session,
    following,
    replaceSaved,
    installer,
    holds,
    notebookRef,
    slotRef,
    reloadRef,
    setInstallOutcome
  ]);
  // The text is measured as the saver writes it, so a large notebook is serialized once per save.
  const readText = (read: () => Notebook): string => {
    const current = read();
    const text = writeNotebookFile(current);
    measureText(text, current);
    return text;
  };
  // Typing drops a follow waiting to happen, so the person's text always wins.
  const edit: NotebookEdit = (read, change = 'edit') => {
    if (change === 'recording') {
      saver.record(() => readText(read));
      return;
    }
    following.cancel();
    saver.edit(() => readText(read));
  };
  const takeTheirs = (): void =>
    takeSavedElsewhere({saveState, replaceSaved, store, saver, setProblem: setReplacementProblem});
  return (
    <EditorPlaceProvider storageKey={editorPlaceKey} store={store} notebookId={opening.id} root={notebookRef}>
      <div ref={notebookRef} className={contents} inert={isLeavingNotebook}>
        <SizeRefusalContext value={sizeRefusal}>
          <NotebookView
            notebookId={opening.id}
            notebookStore={store}
            readOpeningVersion={saver.readVersion}
            opening={{notebook, text: preparedText, carried: carriedRun}}
            restore={restore}
            renderFrame={(frame, access) =>
              renderDraftFrame(frame, access, {
                id: opening.id,
                store,
                drafting: {save: saver.save, readSaved: saver.readSavedSnapshot, replaceSaved},
                readLife: saver.readLife,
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
                slotRef={slotRef}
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
        </SizeRefusalContext>
      </div>
    </EditorPlaceProvider>
  );
}

/** The draft's notices above its notebook: the host's, a failed install, a conflict, a refusal. */
function DraftNotices({
  notebookId,
  store,
  installOutcome,
  slotRef,
  reloadRef,
  saveState,
  saver,
  title,
  onTakeTheirs,
  replacementProblem
}: {
  notebookId: string;
  store: NotebookStore;
  installOutcome: InstallOutcome;
  slotRef: RefObject<HTMLDivElement | null>;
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
      {installOutcome !== 'working' && (
        // Where focus rests while the page waits for its rebuild: outside the held notebook, taking no
        // key, and where the alert appears if the rebuild can't put things right.
        <div ref={slotRef} className={outcomeSlot} tabIndex={-1}>
          {installOutcome === 'failed' && <FailedInstallNotice reloadRef={reloadRef} />}
        </div>
      )}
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
    <AlertNotice
      actions={
        <Button ref={reloadRef} variant="secondary" onPress={reloadPage}>
          Reload page
        </Button>
      }
    >
      <p>{INSTALL_FAILED}</p>
    </AlertNotice>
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
  const {host, open, isHistoryOpen, canOpenHistory, startHistoryVisit} = useDraftPanels(api.notebookId);
  const {drafts} = useApp();
  const connection = useRef<ReturnType<typeof drafts.connectAccess> | undefined>(undefined);
  const dispatch = useEditorDispatch();
  const dependencies = useDependencies();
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
    // A host's asynchronous answer can arrive after this draft has retired.
    if (connection.current === undefined) {
      return;
    }
    if (Panel === undefined) {
      throw new Error('This draft has no panel to open.');
    }
    dispatch(draftPanelChanged('host'));
  };
  const closePanel = (): void => {
    if (connection.current === undefined) {
      return;
    }
    dispatch(draftPanelChanged(undefined));
  };
  const togglePanel = (): void => {
    if (open === 'host') {
      closePanel();
      return;
    }
    openPanel();
  };
  useSheetClosedByDrawer(open !== undefined, closePanel);
  const action = host.slots?.draftAction?.(api, togglePanel);
  const beside = (
    <>
      <DependenciesPanel
        api={api}
        isOpen={open === 'dependencies'}
        onClose={closePanel}
        dependencies={dependencies}
        store={store}
        readNodePath={specifier => host.paths.node?.(specifier, undefined)}
      />
      <HistoryMount />
      {Panel !== undefined && (
        <Panel
          api={api}
          isOpen={open === 'host'}
          onOpen={openPanel}
          onClose={() => dispatch(draftPanelChanged(undefined))}
        />
      )}
    </>
  );
  const actions = [
    ...(frame.actions ?? []),
    ...(frame.modes?.mode === 'read'
      ? []
      : [
          {
            id: 'dependencies',
            label: dependencies.label,
            glyph: packageGlyph,
            shape: 'icon' as const,
            isPressed: open === 'dependencies',
            onAction: () => {
              const next = open === 'dependencies' ? undefined : 'dependencies';
              dispatch(draftPanelChanged(next));
            }
          }
        ]),
    ...computeHistoryActions({
      versions: store.versions,
      isOpen: isHistoryOpen,
      canOpen: canOpenHistory,
      onAction: () => {
        startHistoryVisit?.();
        dispatch(
          draftPanelChanged(isHistoryOpen ? undefined : {kind: 'history', notebookId: api.notebookId})
        );
      }
    })
  ];
  const primary = computeDraftPrimary(action, frame.primary, {
    isAvailable: Panel !== undefined,
    isOpen: open === 'host'
  });
  return (
    <PageFrame
      {...frame}
      modes={computeDraftModes(frame.modes, computeDraftHeadingKey(store, api.notebookId))}
      actions={actions}
      primary={primary}
      beside={beside}
    />
  );
}

/*
 * Styles.
 */

/** A page's note in place of a notebook: its heading, then each paragraph, spaced as the page's body is. */
const pageNote = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'page.gap',
  fontSize: 'note',
  color: 'text.muted'
});

const saveProblem = css({fontSize: 'note', color: 'danger'});

const outcomeSlot = css({display: 'flex', flexDirection: 'column', gap: 'notebook'});

/** A box for a ref, which leaves the page's layout as it was. */
const contents = css({display: 'contents'});

/*
 * Hooks.
 */

/** The run a copy's editor starts from, worked out once for the editor's life. */
function useCarriedRun(opened: DraftOpened): CarriedRun {
  const [run] = useState(() => computeCarriedRun(opened.carried, opened.notebook.cells, opened.text));
  return run;
}

/**
 * The results a copy carried, which its editor opens on. A notebook that carries none, or whose results
 * this page already read, answers at once.
 * @sideEffect Reads `localStorage`, and IndexedDB when only it can say.
 */
function useCarriedResults(notebookId: string) {
  return useQuery({
    queryKey: ['carried-results', notebookId],
    initialData: () => {
      const known = readKnownCarriedResults(notebookId);
      return known === 'unknown' ? undefined : known;
    },
    queryFn: () => loadCarriedResults(notebookId),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false
  });
}

/**
 * How the host refuses the draft's text for its size, measured from the opening and then from each text
 * the draft writes, with the largest Data cell to show it.
 */
function useDraftSizeRefusal(opening: NotebookOpening, notebook: Notebook) {
  const {host} = useApp();
  const useSizeRefusal = host.slots?.useSizeRefusal ?? useNoSizeRefusal;
  const describe = useSizeRefusal(opening.id);
  const measure = (text: string, current: Notebook): SizeRefusal | undefined => {
    const message = describe?.(text, current);
    const cellName = message === undefined ? undefined : findLargestDataCell(current);
    return message === undefined || cellName === undefined ? undefined : {message, cellName};
  };
  const [sizeRefusal, setSizeRefusal] = useState(() => measure(opening.text, notebook));
  return {
    sizeRefusal,
    measureText: (text: string, current: Notebook): void => setSizeRefusal(measure(text, current))
  };
}

/** A host that keeps no size limit refuses no text. */
function useNoSizeRefusal(): undefined {
  return undefined;
}

/** @sideEffect Subscribes to the draft's panel selection. */
function useDraftPanels(notebookId: string) {
  const {host} = useEditor();
  const open = useEditorSelector(selectDraftPanel);
  const history = useContext(HistoryContext);
  return {
    host,
    open,
    isHistoryOpen: typeof open === 'object' && open.kind === 'history' && open.notebookId === notebookId,
    canOpenHistory: history?.answer !== undefined,
    startHistoryVisit: history?.startVisit
  };
}

/** @sideEffect Subscribes to the mounted editor without owning its lifetime. */
function useHistoryAccess(store: NotebookStore, notebookId: string): DraftActionApi | undefined {
  const {drafts} = useApp();
  const read = () => drafts.readAccess(store, notebookId);
  return useSyncExternalStore(listener => drafts.subscribeAccess(store, notebookId, listener), read, read);
}

/** @sideEffect Carries one mounted panel and its focus between editor frames. */
function useHistoryMount(store: NotebookStore, notebookId: string) {
  const isHydrated = useIsHydrated();
  const [owner, setOwner] = useState<{notebookId: string; surface: HistorySurface | undefined}>(() => ({
    notebookId,
    surface: undefined
  }));
  const [visit, setVisit] = useState(0);
  if (
    owner.notebookId !== notebookId ||
    (isHydrated && store.versions !== undefined && owner.surface === undefined)
  ) {
    setOwner({
      notebookId,
      surface: isHydrated && store.versions !== undefined ? createHistorySurface() : undefined
    });
  }
  useLayoutEffect(() => () => owner.surface?.element.remove(), [owner.surface]);
  return {surface: owner.surface, visit, startVisit: () => setVisit(value => value + 1)};
}

/** @sideEffect Refreshes metadata for the next History visit without moving the current one. */
function useDraftVersions(
  store: NotebookStore,
  id: string,
  pageId: string,
  ownerRevision: number,
  openingVersions: NotebookOpening['versions']
) {
  const mount = useHistoryMount(store, id);
  // A newly admitted notebook already has its real editor, so only History waits for its metadata.
  const [creation, setCreation] = useState(() => ({
    id,
    isFresh: readFreshNotebookOpening(store, id) !== undefined
  }));
  if (creation.id !== id) {
    setCreation({id, isFresh: readFreshNotebookOpening(store, id) !== undefined});
  }
  const query = useQuery({
    queryKey: ['draft-versions', id, pageId, ownerRevision],
    queryFn: async () => (await store.versions?.list(id)) ?? {kind: 'ok' as const, value: []},
    enabled: store.versions !== undefined,
    placeholderData: openingVersions === undefined ? undefined : {kind: 'ok', value: openingVersions},
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: retryUnlessRefused
  });
  const refresh = async () => {
    const result = await query.refetch();
    if (result.error !== null) {
      throw result.error;
    }
    if (result.data === undefined) {
      throw new Error('History could not be loaded. Close History and try again.');
    }
    return result.data;
  };
  const hearVersions = useEffectEvent(() => void query.refetch());
  useEffect(() => {
    if (store.versions === undefined) {
      return undefined;
    }
    return store.subscribe(change => {
      if (change === undefined || change.notebookId === id) {
        hearVersions();
      }
    });
  }, [store, id]);
  return {
    shouldWait: store.versions !== undefined && query.isPending && !creation.isFresh,
    value: {
      ...mount,
      answer: query.isPending
        ? undefined
        : (query.data ?? {
            kind: 'refused' as const,
            message: query.error?.message ?? 'History could not be loaded. Close History and try again.'
          }),
      refresh
    }
  };
}

/**
 * A page's answer to an install that fails partway: the elements it holds and focuses, and how far it has
 * got. Past the bound, it says the page can't go on.
 */
function useFailedInstall() {
  const notebookRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const reloadRef = useRef<HTMLButtonElement>(null);
  const [installOutcome, setInstallOutcome] = useState<InstallOutcome>('working');
  useInstallOutcomeBound(installOutcome, () => showFailedInstall(slotRef, reloadRef, setInstallOutcome));
  return {installOutcome, setInstallOutcome, notebookRef, slotRef, reloadRef};
}

/**
 * Shows the alert anyway once a rebuild hasn't come back within `INSTALL_OUTCOME_MS`, so a slow connection
 * never leaves a held page saying nothing. A page that rebuilt is gone, and its wait with it.
 */
function useInstallOutcomeBound(outcome: InstallOutcome, onTimeout: () => void): void {
  const timeOut = useEffectEvent(onTimeout);
  useEffect(() => {
    if (outcome !== 'waiting') {
      return undefined;
    }
    return waitForInstallOutcome(() => timeOut());
  }, [outcome]);
}

/**
 * The notebooks drawer and a panel's sheet each cover the window, so opening the drawer closes the
 * sheet, and the two never stack.
 * @sideEffect Calls `close` as the drawer opens over an open sheet.
 */
function useSheetClosedByDrawer(isPanelOpen: boolean, close: () => void): void {
  const isDrawerOpen = useContext(ShellContext)?.isDrawerOpen === true;
  const isSheet = useIsSidePanelSheet();
  const closeUnderDrawer = useEffectEvent(() => {
    if (isSheet && isPanelOpen) {
      close();
    }
  });
  useEffect(() => {
    if (isDrawerOpen) {
      closeUnderDrawer();
    }
  }, [isDrawerOpen]);
}

/*
 * Helpers.
 */

/**
 * The notebook always reopens in Edit, so entering Preview first records the editor for the next
 * opening's first paint.
 */
function computeDraftModes(
  modes: PageFrameProps['modes'],
  snapshotKey: string | undefined
): PageFrameProps['modes'] {
  if (modes === undefined) {
    return undefined;
  }
  const hiddenAuthorActions = modes.mode === 'read' ? EDIT_ONLY_ACTION_COUNT : 0;
  return {
    ...modes,
    hiddenActionCount: (modes.hiddenActionCount ?? 0) + hiddenAuthorActions,
    onModeChange: next => {
      if (next === 'read' && snapshotKey !== undefined) {
        recordDraftCells(snapshotKey);
      }
      modes.onModeChange(next);
    }
  };
}

function computeDraftPrimary(
  action: PageAction | undefined,
  fallback: PageAction | undefined,
  panel: {readonly isAvailable: boolean; readonly isOpen: boolean}
): PageAction | undefined {
  if (action === undefined) {
    return fallback;
  }
  if (!panel.isAvailable) {
    return action;
  }
  return {...action, isExpanded: panel.isOpen};
}

/** Code-only openings need no asynchronous renderer, including their server-rendered first paint. */
function readOpeningText(notebook: Notebook | undefined): ArticleText | undefined {
  if (notebook === undefined || notebook.cells.some(cell => isTextCell(cell) || isDataCell(cell))) {
    return undefined;
  }
  return {
    templates: new Map(),
    notebook: computeNotebookText({
      cells: [],
      references: {source: notebook.references, parsed: parseBibtex(notebook.references)}
    })
  };
}

function computeFreshOpeningOptions(opening: NotebookOpening | undefined): {initialData?: NotebookOpening} {
  if (opening === undefined) {
    return {};
  }
  return {initialData: opening};
}

/**
 * Takes the version saved elsewhere over this page's conflict, through the guarded replacement, and says
 * why when it can't.
 * @sideEffect Replaces the draft, or sets the replacement's problem.
 */
function takeSavedElsewhere(options: {
  readonly saveState: SaveState;
  readonly replaceSaved: DraftActionApi['replaceSaved'];
  readonly store: NotebookStore;
  readonly saver: DraftSaver & {readonly notebookId: string; readonly checkIsCurrent: () => boolean};
  readonly setProblem: (problem: string | undefined) => void;
}): void {
  const {saveState, replaceSaved, store, saver, setProblem} = options;
  if (saveState.kind !== 'conflict') {
    return;
  }
  setProblem(undefined);
  void replaceSaved(() => readSavedVersion(store, saver.notebookId)).catch(error => {
    if (saver.checkIsCurrent()) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  });
}

/**
 * Stops an editor whose install failed partway, so the notebook it shows, half one version and half
 * another, is never typed into or kept. In the throw's task the saver stops and typing is held, and focus
 * held in the notebook moves to the notice slot. Nothing is said yet: a rebuild usually puts it right.
 * @sideEffect Stops `saver`, makes the notebook's typing regions inert, renders the slot and moves focus.
 */
function stopFailedInstall(
  saver: DraftSaver,
  notebookRef: RefObject<HTMLElement | null>,
  slotRef: RefObject<HTMLElement | null>,
  setOutcome: (outcome: InstallOutcome) => void
): void {
  saver.stop();
  if (notebookRef.current === null) {
    throw new Error('The draft page holds no notebook to stop.');
  }
  const focus = holdTyping(notebookRef.current);
  flushSync(() => setOutcome('waiting'));
  if (focus === 'focus-held') {
    slotRef.current?.focus();
  }
}

/**
 * Says the page can't go on with the notebook it shows, once its rebuild was refused or took too long.
 * Focus resting in the slot moves to the reload.
 * @sideEffect Renders the alert and may move focus.
 */
function showFailedInstall(
  slotRef: RefObject<HTMLElement | null>,
  reloadRef: RefObject<HTMLElement | null>,
  setOutcome: (outcome: InstallOutcome) => void
): void {
  const isResting = slotRef.current !== null && slotRef.current === document.activeElement;
  flushSync(() => setOutcome('failed'));
  if (isResting) {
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
 * The notebook's access as a host gets it, whose reads refuse once the page has stopped saving the draft.
 * A saver only suspended, as it is during every follow, still answers them.
 */
function guardStoppedReads(
  access: DraftNotebookAccess,
  readLife: DraftSaver['readLife']
): DraftNotebookAccess {
  return {
    ...access,
    readNotebook: () => {
      if (readLife() === 'stopped') {
        throw new Error(INACTIVE_DRAFT);
      }
      return access.readNotebook();
    }
  };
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
    readonly readLife: DraftSaver['readLife'];
    readonly installer: DraftInstaller;
    readonly status: ReactNode;
  }
): ReactNode {
  const api =
    access === undefined ? undefined : {...guardStoppedReads(access, draft.readLife), ...draft.drafting};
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
async function followSavedVersion(work: DraftFollowWork): Promise<FollowOutcome> {
  const outcome = await installInPlace(work);
  if (outcome === 'gave-way') {
    return 'gave-way';
  }
  if (outcome === 'installed' || outcome === 'left') {
    return 'followed';
  }
  const {installer} = work;
  const failedRestore = outcome === 'rebuild' ? undefined : outcome.restore;
  // Before the notebook has an access, only the page's scroll is known.
  const restore = failedRestore ??
    installer.readAccess()?.readRestore() ?? {scrollY: window.scrollY, mode: 'edit'};
  try {
    await installer.rebuild(restore, () =>
      work.replaceSaved(() => readSavedVersion(work.store, work.notebookId))
    );
  } catch (error) {
    // A rebuild after a failed install is the page's only way back, so its refusal is said.
    if (failedRestore !== undefined) {
      work.refuse();
    }
    throw error;
  }
  return 'followed';
}

/**
 * Applies the newest saved version to the open notebook, and settles the saver there, unless it answers
 * `rebuild`. It leaves the editor as it is for a version it already shows or a file that doesn't read,
 * and an edit landing meanwhile stops it, so the person's text stays as typed. A field opened meanwhile
 * holds a draft, so it gives way, and the follow tries again once the field is closed.
 * @sideEffect Suspends the saver while it reads and installs.
 */
async function installInPlace({
  heard,
  saver,
  store,
  notebookId,
  installer,
  holds,
  stop
}: DraftFollowWork): Promise<'installed' | 'left' | 'rebuild' | 'gave-way' | FailedInstall> {
  if (installer.readAccess() === undefined) {
    return 'rebuild';
  }
  const revision = saver.readRevision();
  const checkUnchanged = (): 'unchanged' | 'held' => {
    if (!saver.checkIsCurrent() || saver.readRevision() !== revision) {
      throw new Error('The draft changed during the follow.');
    }
    return (holds?.count() ?? 0) > 0 ? 'held' : 'unchanged';
  };
  await saver.suspend();
  try {
    const newer = await readNewerVersion(store, notebookId, saver.readVersion, checkUnchanged);
    if (typeof newer === 'string') {
      return newer;
    }
    const {saved, notebook} = newer;
    const access = installer.readAccess();
    if (access === undefined) {
      return 'rebuild';
    }
    const captureError = await captureReplacedDraft(
      store,
      notebookId,
      saver.readSavedSnapshot().text,
      saved.version,
      'other-writer'
    );
    if (checkUnchanged() === 'held') {
      return 'gave-way';
    }
    const applied = applyOrRebuild(
      installer,
      access,
      {notebook, by: computeFollowAuthor(heard, saved.version)},
      stop
    );
    if (applied !== 'applied') {
      return applied;
    }
    saver.markInstalled(saved.version, writeNotebookFile(notebook));
    reportVersionCaptureError(captureError);
    return 'installed';
  } finally {
    if (saver.checkIsCurrent()) {
      saver.resume();
    }
  }
}

/**
 * The newest saved version and its notebook, or why there's nothing to install: a field opened while it was
 * read, or no newer version that reads.
 * @throws When the draft changed meanwhile, or the notebook is gone.
 */
async function readNewerVersion(
  store: NotebookStore,
  notebookId: string,
  readVersion: () => string,
  checkUnchanged: () => 'unchanged' | 'held'
): Promise<{readonly saved: NotebookOpening; readonly notebook: Notebook} | 'gave-way' | 'left'> {
  if (checkUnchanged() === 'held') {
    return 'gave-way';
  }
  const saved = await store.readSaved(notebookId);
  if (checkUnchanged() === 'held') {
    return 'gave-way';
  }
  if (saved === undefined) {
    throw new Error('The saved notebook is no longer available.');
  }
  const notebook = readNotebookFile(saved.savedText).notebook;
  if (notebook === undefined || saved.version === readVersion()) {
    return 'left';
  }
  return {saved, notebook};
}

/**
 * Applies `saved.notebook` in place, crediting `saved.by`, or answers `rebuild`. An install that throws
 * partway leaves the notebook half changed, so it stops the editor before anything can yield, and only a
 * rebuild from the saved version puts it right. It reads the person's place first, since the stop moves
 * focus to the alert.
 * @sideEffect Edits the open notebook, and stops the editor when that fails.
 */
function applyOrRebuild(
  installer: DraftInstaller,
  access: DraftNotebookAccess,
  saved: {readonly notebook: Notebook; readonly by: ChangeAuthor | undefined},
  stop: () => void
): 'applied' | 'rebuild' | FailedInstall {
  try {
    return installer.apply(() => access.applySaved(saved.notebook, saved.by));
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
    takeEdits: edit => (read, change) => {
      if (!state.isInstalling) {
        edit(read, change);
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

/** @sideEffect Creates the panel's movable DOM mount. */
function createHistorySurface(): HistorySurface {
  const element = document.createElement('div');
  element.className = contents;
  let focus: HTMLElement | undefined;
  return {
    element,
    attach: target => {
      if (target === null) {
        const active = document.activeElement;
        focus = active instanceof HTMLElement && element.contains(active) ? active : undefined;
        return;
      }
      if (element.parentElement !== target) {
        target.append(element);
      }
      if (focus?.isConnected) {
        focus.focus({preventScroll: true});
        focus = undefined;
      }
    }
  };
}

/**
 * Revert replaces the opener's DOM, so focus follows the action rather than its retired button.
 * @sideEffect Focuses the current History control or its overflow.
 */
function returnHistoryFocus(): void {
  for (const trigger of document.querySelectorAll<HTMLElement>('[data-page-bar] button[aria-pressed]')) {
    if (trigger.getAttribute('aria-label') === HISTORY_LABEL && trigger.getClientRects().length > 0) {
      trigger.focus();
      return;
    }
  }
  document.querySelector<HTMLElement>('button[aria-label="More actions"]')?.focus();
}

function computeHistoryActions({
  versions,
  isOpen,
  canOpen,
  onAction
}: {
  readonly versions: NotebookStore['versions'];
  readonly isOpen: boolean;
  readonly canOpen: boolean;
  readonly onAction: () => void;
}): readonly PageAction[] {
  if (versions === undefined) {
    return [];
  }
  return [
    {
      id: 'history',
      label: HISTORY_LABEL,
      glyph: historyGlyph,
      shape: 'icon',
      isPressed: isOpen,
      isDisabled: !canOpen,
      onAction
    }
  ];
}
