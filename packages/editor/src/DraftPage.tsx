import {useQuery, useQueryClient} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {Link} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useState} from 'react';

import {DraftConflict} from '#/DraftConflict.tsx';
import {computeOpeningState, createDraftSaver} from '#/draftSaver.ts';
import {useEditor} from '#/EditorProvider.tsx';
import {NotebookView} from '#/NotebookView.tsx';
import {saveStateChanged, selectSaveState, sessionClosed} from '#/state/draft.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import type {NotebookOpening} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const FILE_SUFFIX = '.typerion.md';

const NOT_FOUND = 'not-found';

/** A file name for a notebook whose title gives none. */
const FALLBACK_NAME = 'notebook';

/*
 * Components.
 */

/** A notebook's editor, which keeps every edit in the host's store. */
export function DraftPage({id}: {id: string}) {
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
    return <p className={pageNote}>Opening the notebook…</p>;
  }
  if (opening.isError) {
    return (
      <p className={pageNote} role="alert">
        {opening.error.message}
      </p>
    );
  }
  if (opening.data === NOT_FOUND) {
    return (
      <div className={pageNote}>
        <h1 className={title}>This notebook isn’t here</h1>
        <p>
          It may have been deleted, or kept in another browser. <Link href={host.paths.home}>Go home</Link>
        </p>
      </div>
    );
  }
  // A new opening, of another notebook or of this one afresh, is a new editor with its own saves.
  return <DraftEditor key={`${opening.data.id}:${opening.dataUpdatedAt}`} opening={opening.data} />;
}

function DraftEditor({opening}: {opening: NotebookOpening}) {
  const read = readNotebookFile(opening.text);
  if (read.notebook === undefined) {
    return (
      <div className={pageNote}>
        <h1 className={title}>This notebook can’t be opened</h1>
        <p>Its file doesn’t read: {read.problems[0].code}.</p>
      </div>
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
    <div className={page}>
      <NotebookView
        notebookId={opening.id}
        notebook={notebook}
        notices={
          <>
            {saveState.kind === 'conflict' && (
              <DraftConflict
                problem={saveState.problem}
                onKeepMine={() => void saver.keepMine()}
                onDownloadMine={() => downloadText(saver.readText(), notebook.title)}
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
    </div>
  );
}

/*
 * Styles.
 */

const page = css({display: 'flex', flexDirection: 'column', gap: 'notebook', minWidth: 'none'});

const pageNote = css({fontSize: 'note', color: 'text.muted'});

const title = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const saveProblem = css({fontSize: 'note', color: 'danger'});

/*
 * Helpers.
 */

function computeOpeningKey(id: string): readonly ['notebook', string] {
  return ['notebook', id];
}

/**
 * Saves `text` as a notebook file named for its title.
 * @sideEffect Starts a download in the browser.
 */
function downloadText(text: string | undefined, notebookTitle: string): void {
  if (text === undefined) {
    return;
  }
  const url = URL.createObjectURL(new Blob([text], {type: 'text/markdown'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${computeFileName(notebookTitle)}${FILE_SUFFIX}`;
  link.click();
  // The click has handed the file to the browser, so the URL can go once this task ends.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** The title as a file name's safe letters, as `circle-area` for "Circle area". */
function computeFileName(notebookTitle: string): string {
  const name = notebookTitle
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');
  return name === '' ? FALLBACK_NAME : name;
}
