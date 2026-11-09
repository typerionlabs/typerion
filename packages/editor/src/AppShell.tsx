import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Button, IconButton, Link, settingsGlyph, ThemeToggle, useIsHydrated} from '@typerionlabs/ui';
import {lazy, Suspense, useEffect, useId, useState} from 'react';
import type {ReactNode} from 'react';

import {useEditor} from '#/EditorProvider.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const NOTEBOOKS_QUERY_KEY = ['notebooks'] as const;

const SettingsDialog = lazy(() =>
  import('#/SettingsDialog.tsx').then(module => ({default: module.SettingsDialog}))
);

/*
 * Components.
 */

/** The sidebar of notebooks beside the page. `currentId` is the notebook the page edits, if any. */
export function AppShell({currentId, children}: {currentId: string | undefined; children: ReactNode}) {
  const {host} = useEditor();
  return (
    <div className={shell}>
      <nav className={sidebar} aria-label="Your notebooks">
        <div className={brandRow}>
          <span className={linkTarget}>
            <Link href={host.paths.home}>Typerion</Link>
          </span>
          <ThemeToggle />
        </div>
        <NewNotebookButton />
        <NotebookRows currentId={currentId} />
        <SettingsCorner />
      </nav>
      <main className={content}>{children}</main>
    </div>
  );
}

function SettingsCorner() {
  const [isOpen, setIsOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const isHydrated = useIsHydrated();
  return (
    <div className={settingsCorner}>
      <IconButton
        glyph={settingsGlyph}
        label="Settings"
        isDisabled={!isHydrated}
        variant="quiet"
        onPress={event => {
          // Safari otherwise leaves focus behind, so the dialog would restore it to the wrong control.
          if (event.target instanceof HTMLElement) {
            event.target.focus();
          }
          setHasOpened(true);
          setIsOpen(true);
        }}
      />
      {hasOpened && (
        <Suspense>
          <SettingsDialog isOpen={isOpen} onOpenChange={setIsOpen} />
        </Suspense>
      )}
    </div>
  );
}

/** Starts a draft with one empty TypeScript cell, and opens it. */
function NewNotebookButton() {
  const {host} = useEditor();
  const [error, setError] = useState<string | undefined>(undefined);
  // A second press while the first is starting would start a second notebook.
  const [isStarting, setIsStarting] = useState(false);
  // Its press is a React handler, so it waits for hydration rather than doing nothing before it.
  const isHydrated = useIsHydrated();
  const start = async (): Promise<void> => {
    setIsStarting(true);
    setError(undefined);
    try {
      const {id} = await host.store.create();
      host.navigate(host.paths.edit(id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsStarting(false);
    }
  };
  return (
    <>
      <Button isPending={isStarting} isDisabled={!isHydrated} onPress={() => void start()}>
        New notebook
      </Button>
      {error !== undefined && (
        <p className={problem} role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** The store's notebooks, newest first, kept current as this tab or another changes one. */
function NotebookRows({currentId}: {currentId: string | undefined}) {
  const {host} = useEditor();
  const queryClient = useQueryClient();
  const headingId = useId();
  const notebooks = useQuery({queryKey: NOTEBOOKS_QUERY_KEY, queryFn: host.store.list});
  useEffect(
    () => host.store.subscribe(() => void queryClient.invalidateQueries({queryKey: NOTEBOOKS_QUERY_KEY})),
    [host, queryClient]
  );
  return (
    <section aria-labelledby={headingId}>
      <h2 className={listHeading} id={headingId}>
        Notebooks
      </h2>
      {notebooks.isError && (
        <p className={problem} role="alert">
          {notebooks.error.message}
        </p>
      )}
      {notebooks.data?.length === 0 && <p className={emptyLine}>Your notebooks show up here.</p>}
      <ul aria-busy={notebooks.isPending}>
        {notebooks.data?.map(summary => (
          <li className={row} key={summary.id} data-current={summary.id === currentId}>
            <Link
              href={host.paths.edit(summary.id)}
              aria-current={summary.id === currentId ? 'page' : undefined}
            >
              {summary.title === '' ? 'Untitled' : summary.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/*
 * Styles.
 */

const shell = css({sidebar: {display: 'flex', alignItems: 'flex-start'}});

const sidebar = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 'sidebar.gap',
  padding: 'sidebar',
  backgroundColor: 'surface',
  borderBottomWidth: 'control',
  borderBottomStyle: 'solid',
  borderBottomColor: 'border',
  sidebar: {
    position: 'sticky',
    top: 'none',
    flex: 'none',
    width: 'sidebar',
    height: 'fullHeight',
    borderBottomWidth: 'none',
    borderRightWidth: 'control',
    borderRightStyle: 'solid',
    borderRightColor: 'border'
  }
});

const brandRow = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'sidebar.gap',
  alignSelf: 'stretch'
});

const content = css({flex: '1', minWidth: 'none', padding: 'page'});

const settingsCorner = css({
  display: 'flex',
  justifyContent: 'flex-end',
  alignSelf: 'stretch',
  marginTop: 'auto'
});

const listHeading = css({
  paddingBlock: 'row.headingTop',
  fontSize: 'row.heading',
  fontWeight: 'current',
  color: 'text.muted'
});

/** A finger's reach for each link, which a mouse doesn't need. */
const linkTarget = css({
  '& > a': {_pointerCoarse: {display: 'inline-flex', alignItems: 'center', minHeight: 'touchTarget'}}
});

const row = css({
  paddingBlock: 'row.block',
  fontSize: 'row',
  '&[data-current="true"]': {fontWeight: 'current'},
  '& > a': {_pointerCoarse: {display: 'flex', alignItems: 'center', minHeight: 'touchTarget'}}
});

const emptyLine = css({fontSize: 'row', color: 'text.muted'});

const problem = css({fontSize: 'hint', color: 'danger'});
