import type {UseQueryResult} from '@tanstack/react-query';
import {
  BrandMark,
  Button,
  Icon,
  IconButton,
  Link,
  addGlyph,
  moreHorizontalGlyph,
  settingsGlyph,
  useIsHydrated
} from '@typerionlabs/ui';
import {lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {OpenNotebookFile} from '#/OpenNotebookFile.tsx';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {EditorHost, NotebookSummary} from '#/types/host.ts';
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

type NotebookListOwner = {
  currentId: string | undefined;
  rows: readonly NotebookSummary[] | undefined;
};

type RemovedNotebookFocus = {
  readonly owner: NotebookListOwner;
  readonly id: string;
  readonly nextId: string | undefined;
  readonly currentId: string | undefined;
  readonly dialog: Element | undefined;
};

/*
 * Constants.
 */

const BRAND_MARK_SIZE = 22;
const PATH_ID_MARKER = 'typerionidmarker';
const SettingsDialog = lazy(() =>
  import('#/SettingsDialog.tsx').then(module => ({default: module.SettingsDialog}))
);
const NotebookRowMenu = lazy(() =>
  import('#/NotebookRowMenu.tsx').then(module => ({default: module.NotebookRowMenu}))
);

/*
 * Components.
 */

/** The same notebooks and actions inhabit the column and the phone drawer. */
export function SidebarContents({
  placement,
  currentId,
  notebooks,
  onRemove
}: {
  placement: 'sidebar' | 'drawer';
  currentId: string | undefined;
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
  onRemove: (id: string) => Promise<void>;
}) {
  const {host} = useApp();
  const newNotebookButton = useRef<HTMLButtonElement>(null);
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
        <NewNotebookButton
          key={currentId === undefined ? 'new:home' : `new:notebook:${currentId}`}
          buttonRef={newNotebookButton}
        />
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
      <NotebookRows
        currentId={currentId}
        notebooks={notebooks}
        newNotebookButton={newNotebookButton}
        onRemove={onRemove}
      />
      <div className={corner}>
        {host.slots?.corner}
        <SettingsCorner />
      </div>
    </>
  );
}

function SettingsCorner() {
  const {host} = useApp();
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

function NewNotebookButton({buttonRef}: {buttonRef: RefObject<HTMLButtonElement | null>}) {
  const {host} = useApp();
  const [error, setError] = useState<string | undefined>(undefined);
  const [isStarting, setIsStarting] = useState(false);
  const [owner, setOwner] = useState(() => ({host}));
  const currentOwner = useRef<typeof owner | undefined>(undefined);
  if (owner.host !== host) {
    setOwner({host});
    setIsStarting(false);
    setError(undefined);
  }
  useLayoutEffect(() => {
    currentOwner.current = owner;
    return () => {
      currentOwner.current = undefined;
    };
  }, [owner]);
  const isHydrated = useIsHydrated();
  const start = async (): Promise<void> => {
    setError(undefined);
    try {
      const refusal = owner.host.store.readCreationRefusal?.();
      if (refusal !== undefined) {
        throw new Error(refusal);
      }
      setIsStarting(true);
      const {id} = await owner.host.store.create();
      if (currentOwner.current === owner) {
        owner.host.navigate(owner.host.paths.edit(id));
      }
    } catch (caught) {
      if (currentOwner.current === owner) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    } finally {
      if (currentOwner.current === owner) {
        setIsStarting(false);
      }
    }
  };
  return (
    <>
      <Button
        ref={buttonRef}
        variant="quiet"
        isPending={isStarting}
        isDisabled={!isHydrated}
        onPress={() => void start()}
      >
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
  notebooks,
  newNotebookButton,
  onRemove
}: {
  currentId: string | undefined;
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
  newNotebookButton: RefObject<HTMLButtonElement | null>;
  onRemove: (id: string) => Promise<void>;
}) {
  const {host} = useApp();
  const headingId = useId();
  const listId = useId();
  const templateId = useId();
  const list = useRef<HTMLUListElement>(null);
  const remove = useNotebookRowRemoval(host, currentId, notebooks, list, newNotebookButton, onRemove);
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
                  <NotebookRowMenuStandIn />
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
        <ul ref={list}>
          {notebooks.data?.map(summary => (
            <li className={row} key={summary.id} data-current={summary.id === currentId}>
              <Link
                href={host.paths.edit(summary.id)}
                data-notebook-id={summary.id}
                aria-current={summary.id === currentId ? 'page' : undefined}
              >
                {describeNotebookTitle(summary.title)}
              </Link>
              <Suspense fallback={<NotebookRowMenuStandIn />}>
                <NotebookRowMenu notebook={summary} onRemove={remove} />
              </Suspense>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NotebookRowMenuStandIn() {
  return (
    <IconButton glyph={moreHorizontalGlyph} label="Notebook actions" variant="quiet" size="sm" isDisabled />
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
  display: 'flex',
  alignItems: 'center',
  gap: 'row.gap',
  paddingBlock: 'row.block',
  fontSize: 'row',
  '&[data-current="true"]': {fontWeight: 'current'},
  '& > a': {
    display: 'block',
    flex: '1',
    minWidth: 'none',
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

/**
 * Focus belongs to the surviving list, separately from the shell that owns the storage write.
 * @sideEffect Restores focus after the removed row retires.
 */
function useNotebookRowRemoval(
  host: EditorHost,
  currentId: string | undefined,
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>,
  list: RefObject<HTMLUListElement | null>,
  newNotebookButton: RefObject<HTMLButtonElement | null>,
  onRemove: (id: string) => Promise<void>
): (id: string) => Promise<void> {
  const owner = useRef<NotebookListOwner | undefined>(undefined);
  const pendingFocus = useRef<RemovedNotebookFocus | undefined>(undefined);
  const [focusRevision, advanceFocus] = useState(0);
  useLayoutEffect(() => {
    owner.current = {currentId: undefined, rows: undefined};
    pendingFocus.current = undefined;
    return () => {
      owner.current = undefined;
    };
  }, [host]);
  useLayoutEffect(() => {
    if (owner.current !== undefined) {
      owner.current.currentId = currentId;
      owner.current.rows = notebooks.data;
    }
  }, [host, currentId, notebooks.data]);
  useEffect(() => {
    const focus = pendingFocus.current;
    if (focus === undefined) {
      return;
    }
    if (focus.owner !== owner.current || focus.currentId !== currentId) {
      pendingFocus.current = undefined;
      return;
    }
    if (notebooks.data === undefined || notebooks.data.some(notebook => notebook.id === focus.id)) {
      return;
    }
    restoreRemovedNotebookFocus(focus, list.current, newNotebookButton.current);
    pendingFocus.current = undefined;
  }, [currentId, focusRevision, notebooks.data, list, newNotebookButton]);
  return async id => {
    const current = owner.current;
    if (current === undefined) {
      throw new Error('Deleting a notebook needs its current notebook list.');
    }
    const startingId = current.currentId;
    const index = current.rows?.findIndex(notebook => notebook.id === id) ?? -1;
    const nextId = index < 0 ? undefined : current.rows?.[index + 1]?.id;
    const dialog = document.activeElement?.closest('[role="alertdialog"]') ?? undefined;
    await onRemove(id);
    if (owner.current !== current) {
      return;
    }
    if (current.currentId !== id && current.currentId === startingId) {
      pendingFocus.current = {owner: current, id, nextId, currentId: startingId, dialog};
      advanceFocus(revision => revision + 1);
    }
  };
}

/** @sideEffect Moves focus only while the deleted row's confirmation still owns it. */
function restoreRemovedNotebookFocus(
  focus: RemovedNotebookFocus,
  list: HTMLUListElement | null,
  newNotebookButton: HTMLButtonElement | null
): void {
  const active = document.activeElement;
  if (active !== document.body && focus.dialog?.contains(active) !== true) {
    return;
  }
  const next =
    focus.nextId === undefined
      ? undefined
      : list?.querySelector<HTMLElement>(`[data-notebook-id="${CSS.escape(focus.nextId)}"]`);
  (next ?? newNotebookButton)?.focus();
}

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
