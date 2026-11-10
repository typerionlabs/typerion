import type {UseQueryResult} from '@tanstack/react-query';
import {
  BrandMark,
  Button,
  Icon,
  IconButton,
  Link,
  addGlyph,
  settingsGlyph,
  useIsHydrated
} from '@typerionlabs/ui';
import {lazy, Suspense, useId, useState} from 'react';

import {useEditor} from '#/EditorProvider.tsx';
import {OpenNotebookFile} from '#/OpenNotebookFile.tsx';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {NotebookSummary} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type SnapshotConfig = {
  readonly storageKey: string;
  readonly listId: string;
  readonly templateId: string;
  readonly currentId: string | undefined;
  readonly editPath: string;
  readonly marker: string;
};

/*
 * Constants.
 */

const BRAND_MARK_SIZE = 22;
const PATH_ID_MARKER = 'typerionidmarker';
const SettingsDialog = lazy(() =>
  import('#/SettingsDialog.tsx').then(module => ({default: module.SettingsDialog}))
);

/*
 * Components.
 */

/** The same notebooks and actions inhabit the column and the phone drawer. */
export function SidebarContents({
  placement,
  currentId,
  notebooks
}: {
  placement: 'sidebar' | 'drawer';
  currentId: string | undefined;
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
}) {
  const {host} = useEditor();
  return (
    <>
      <div className={brandRow}>
        <span className={brandLink}>
          <Link href={host.paths.home}>
            <BrandMark size={BRAND_MARK_SIZE} />
            <span>Typerion</span>
          </Link>
        </span>
        <SidebarToggle placement={placement} />
      </div>
      <div className={actions}>
        <NewNotebookButton />
        <OpenNotebookFile
          key={currentId === undefined ? 'home' : `notebook:${currentId}`}
          host={host}
          presentation="button"
        />
      </div>
      {host.slots?.routes !== undefined && (
        <div className={routes}>
          {host.slots.routes.map(route => (
            <span className={routeLink} key={route.href}>
              <Link href={route.href}>
                {route.glyph !== undefined && <Icon glyph={route.glyph} size="label" />}
                {route.label}
              </Link>
            </span>
          ))}
        </div>
      )}
      <NotebookRows currentId={currentId} notebooks={notebooks} />
      <div className={corner}>
        {host.slots?.corner}
        <SettingsCorner />
      </div>
    </>
  );
}

function SettingsCorner() {
  const {host} = useEditor();
  const [isOpen, setIsOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const isHydrated = useIsHydrated();
  return (
    <>
      <IconButton
        glyph={settingsGlyph}
        label="Settings"
        isDisabled={!isHydrated}
        variant="quiet"
        onPress={event => {
          if (event.target instanceof HTMLElement) {
            event.target.focus();
          }
          setHasOpened(true);
          setIsOpen(true);
        }}
      />
      {hasOpened && (
        <Suspense>
          <SettingsDialog isOpen={isOpen} onOpenChange={setIsOpen} sections={host.slots?.settings} />
        </Suspense>
      )}
    </>
  );
}

function NewNotebookButton() {
  const {host} = useEditor();
  const [error, setError] = useState<string | undefined>(undefined);
  const [isStarting, setIsStarting] = useState(false);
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
      <Button variant="quiet" isPending={isStarting} isDisabled={!isHydrated} onPress={() => void start()}>
        <Icon glyph={addGlyph} size="label" />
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

function NotebookRows({
  currentId,
  notebooks
}: {
  currentId: string | undefined;
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
}) {
  const {host} = useEditor();
  const headingId = useId();
  const listId = useId();
  const templateId = useId();
  const Script = host.Script;
  const storageKey = host.store.keptListStorageKey;
  const editPath = host.paths.edit(PATH_ID_MARKER);
  if (storageKey !== undefined && !editPath.includes(PATH_ID_MARKER)) {
    throw new Error('Notebook edit paths must retain the notebook id for the saved sidebar rows.');
  }
  return (
    <section className={notebooksSection} aria-labelledby={headingId}>
      <h2 className={listHeading} id={headingId}>
        Notebooks
      </h2>
      {notebooks.isError && (
        <p className={problem} role="alert">
          {notebooks.error.message}
        </p>
      )}
      {notebooks.data?.length === 0 && <p className={emptyLine}>Your notebooks show up here.</p>}
      {notebooks.isPending ? (
        <>
          <ul id={listId} aria-busy dangerouslySetInnerHTML={{__html: ''}} suppressHydrationWarning />
          {storageKey !== undefined && (
            <>
              <template id={templateId}>
                <li className={row}>
                  <Link href={editPath}>Notebook</Link>
                </li>
              </template>
              <Script>
                {computeSnapshotRowsScript({
                  storageKey,
                  listId,
                  templateId,
                  currentId,
                  editPath,
                  marker: PATH_ID_MARKER
                })}
              </Script>
            </>
          )}
        </>
      ) : (
        <ul>
          {notebooks.data?.map(summary => (
            <li className={row} key={summary.id} data-current={summary.id === currentId}>
              <Link
                href={host.paths.edit(summary.id)}
                aria-current={summary.id === currentId ? 'page' : undefined}
              >
                {describeNotebookTitle(summary.title)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/*
 * Styles.
 */

const brandRow = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'sidebar.gap'
});
const brandLink = css({
  '& > a': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 'pageBar.gap',
    fontFamily: 'heading',
    fontSize: 'pageBrand',
    letterSpacing: 'pageBrand',
    color: 'text',
    textDecoration: 'none',
    _pointerCoarse: {minHeight: 'touchTarget'}
  }
});
const actions = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'row.gap',
  '& button': {justifyContent: 'flex-start'}
});
const routes = css({display: 'flex', flexDirection: 'column', gap: 'row.gap'});
const routeLink = css({
  '& > a': {display: 'flex', alignItems: 'center', gap: 'row.gap', _pointerCoarse: {minHeight: 'touchTarget'}}
});
const corner = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 'sidebar.gap',
  marginTop: 'auto'
});
const notebooksSection = css({minHeight: 'none', flex: '1', overflowY: 'auto'});
const listHeading = css({
  paddingBlock: 'row.headingTop',
  fontSize: 'row.heading',
  fontWeight: 'current',
  color: 'text.muted'
});
const row = css({
  paddingBlock: 'row.block',
  fontSize: 'row',
  '&[data-current="true"]': {fontWeight: 'current'},
  '& > a': {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    _pointerCoarse: {display: 'flex', alignItems: 'center', minHeight: 'touchTarget'}
  }
});
const emptyLine = css({fontSize: 'row', color: 'text.muted'});
const problem = css({fontSize: 'hint', color: 'danger'});

/*
 * Helpers.
 */

function describeNotebookTitle(title: string): string {
  return title.trim() === '' ? 'Untitled' : title;
}

function computeSnapshotRowsScript(config: SnapshotConfig): string {
  const serialized = JSON.stringify(config)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return `(${drawSnapshotRows.toString()})(${serialized}, ${describeNotebookTitle.toString()}, ${readSnapshotRows.toString()}, ${checkIsSnapshotSummary.toString()});`;
}

/** @sideEffect Reads the optional first-paint summary cache. */
function readSnapshotRows(storageKey: string): readonly unknown[] | undefined {
  try {
    const text = window.localStorage.getItem(storageKey);
    const value: unknown = text === null ? undefined : JSON.parse(text);
    return Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function checkIsSnapshotSummary(value: unknown): value is NotebookSummary {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    'title' in value &&
    typeof value.title === 'string' &&
    'editedAt' in value &&
    Number.isFinite(value.editedAt)
  );
}

/** @sideEffect Paints escaped public summary hints until the actual store list replaces them. */
function drawSnapshotRows(
  config: SnapshotConfig,
  describeTitle: typeof describeNotebookTitle,
  readRows: typeof readSnapshotRows,
  checkSummary: typeof checkIsSnapshotSummary
): void {
  const list = document.getElementById(config.listId);
  const template = document.getElementById(config.templateId);
  if (list === null || !(template instanceof HTMLTemplateElement)) {
    throw new Error('Saved sidebar rows need their rendered list and link template.');
  }
  const summaries = readRows(config.storageKey);
  if (summaries === undefined) {
    return;
  }
  for (const summary of summaries) {
    if (!checkSummary(summary)) {
      continue;
    }
    const entry = template.content.firstElementChild?.cloneNode(true);
    if (!(entry instanceof HTMLElement)) {
      throw new Error('Saved sidebar rows need a rendered notebook link.');
    }
    const link = entry.querySelector('a');
    if (link === null) {
      throw new Error('Saved sidebar rows need a rendered notebook link.');
    }
    entry.dataset.current = String(summary.id === config.currentId);
    link.href = config.editPath.replace(config.marker, encodeURIComponent(summary.id));
    link.textContent = describeTitle(summary.title);
    if (summary.id === config.currentId) {
      link.setAttribute('aria-current', 'page');
    }
    list.appendChild(entry);
  }
}
