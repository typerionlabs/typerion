import {useQuery, useQueryClient} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {Link} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useState} from 'react';

import {DraftConflict} from '#/DraftConflict.tsx';
import {computeOpeningState, createDraftSaver} from '#/draftSaver.ts';
import {EditorProvider, useEditor} from '#/EditorProvider.tsx';
import {downloadNotebookText} from '#/lib/notebookDownload.ts';
import {NotebookView} from '#/NotebookView.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {saveStateChanged, selectSaveState, sessionClosed} from '#/state/draft.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import type {NotebookOpening} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const NOT_FOUND = 'not-found';

/*
 * Components.
 */

/** A notebook's editor, which keeps every edit in the host's store. */
export function DraftPage({id}: {id: string}) {
  return (
    <EditorProvider>
      <DraftPageContent id={id} />
    </EditorProvider>
  );
}

function DraftPageContent({id}: {id: string}) {
  const {host} = useEditor();
  const opening = useQuery({
    queryKey: computeOpeningKey(id),
    // A query's data can't be `undefined`, so a notebook that isn't there is said with its own value.
    queryFn: async () => (await host.store.open(id)) ?? NOT_FOUND,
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
    return (
      <PageFrame title="Notebook not found">
        <div className={pageNote}>
          <h1 className={title}>This notebook isn’t here</h1>
          <p>
            It may have been deleted, or kept in another browser. <Link href={host.paths.home}>Go home</Link>
          </p>
        </div>
      </PageFrame>
    );
  }
  // A new opening, of another notebook or of this one afresh, is a new editor with its own saves.
  return <DraftEditor key={`${opening.data.id}:${opening.dataUpdatedAt}`} opening={opening.data} />;
}

function DraftEditor({opening}: {opening: NotebookOpening}) {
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
  return <DraftNotebook opening={opening} notebook={read.notebook} />;
}

function DraftNotebook({opening, notebook}: {opening: NotebookOpening; notebook: Notebook}) {
  const {host} = useEditor();
  const queryClient = useQueryClient();
  const dispatch = useEditorDispatch();
  // This editor's own name for its saves, since the same notebook can open afresh in one store.
  const session = useId();
  const saveState =
    useEditorSelector(state => selectSaveState(state, session)) ?? computeOpeningState(opening);
  // Saves still on their way when the editor closes land with no editor to show them, and say nothing.
  // React may close and reopen the effect, as its strict mode does, so each setup opens it again.
  const [saver] = useState(() => {
    const presence = {isOpen: false};
    const created = createDraftSaver(host.store, opening, state => {
      if (presence.isOpen) {
        dispatch(saveStateChanged({session, state}));
      }
    });
    return {
      ...created,
      open: () => {
        presence.isOpen = true;
      },
      close: () => {
        presence.isOpen = false;
      }
    };
  });
  const leave = useEffectEvent(() => saver.leave());
  useEffect(() => {
    saver.open();
    saver.start();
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
      leave();
      saver.close();
      dispatch(sessionClosed(session));
    };
  }, [saver, dispatch, session]);
  const takeTheirs = (): void => {
    saver.discard();
    host.store.dropJournal(opening.id);
    for (const journal of opening.journals) {
      host.store.dropJournal(opening.id, journal);
    }
    void queryClient.refetchQueries({queryKey: computeOpeningKey(opening.id)});
  };
  return (
    <NotebookView
      notebookId={opening.id}
      notebook={notebook}
      renderFrame={frame => <PageFrame {...frame} />}
      notices={
        <>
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
        </>
      }
      onEdit={read => saver.edit(() => writeNotebookFile(read()))}
    />
  );
}

/*
 * Styles.
 */

const pageNote = css({fontSize: 'note', color: 'text.muted'});

const title = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const saveProblem = css({fontSize: 'note', color: 'danger'});

/*
 * Helpers.
 */

function computeOpeningKey(id: string): readonly ['notebook', string] {
  return ['notebook', id];
}
