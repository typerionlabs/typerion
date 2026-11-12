import type {UseQueryResult} from '@tanstack/react-query';
import {
  announce,
  BrandMark,
  Button,
  Icon,
  IconButton,
  Link,
  addGlyph,
  moreHorizontalGlyph,
  infoFilledGlyph,
  infoGlyph,
  settingsGlyph,
  useIsHydrated
} from '@typerionlabs/ui';
import {lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {useCreationRefusal} from '#/lib/creationRefusal.ts';
import {OpenNotebookFile} from '#/OpenNotebookFile.tsx';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {EditorHost, NotebookGroup, NotebookStore, NotebookSummary} from '#/types/host.ts';
import type {SidebarNotebookGroup} from '#/types/sidebar.ts';
import {css, cva} from '#styled-system/css/index.js';

/*
 * Types.
 */

type ListProblem = {message: string; id: string};

type SnapshotConfig = {
  readonly storageKey: string;
  readonly listId: string;
  readonly templateId: string;
  readonly currentId: string | undefined;
  readonly editPath: string;
  readonly marker: string;
};

type GroupSnapshotConfig = SnapshotConfig & {
  readonly ownerKey: string | undefined;
  readonly sectionId: string;
  readonly hideWhenEmpty: boolean;
  readonly statusClasses: Readonly<Record<NonNullable<NotebookSummary['status']>['tone'], string>>;
};

type NotebookListOwner = {
  currentId: string | undefined;
  pathname: string | undefined;
  rows: readonly NotebookSummary[] | undefined;
};

type RemovedNotebookFocus = {
  readonly owner: NotebookListOwner;
  readonly id: string;
  readonly nextId: string | undefined;
  readonly currentId: string | undefined;
  readonly pathname: string | undefined;
  readonly dialog: Element | undefined;
};

/*
 * Constants.
 */

const BRAND_MARK_SIZE = 22;
const PATH_ID_MARKER = 'typerionidmarker';
const NotebookMenu = lazy(() =>
  import('#/NotebookMenu.tsx').then(module => ({default: module.NotebookMenu}))
);

/*
 * Components.
 */

/** The same notebooks and actions inhabit the column and the phone drawer. */
export function SidebarContents({
  placement,
  currentId,
  groups
}: {
  placement: 'sidebar' | 'drawer';
  currentId: string | undefined;
  groups: readonly SidebarNotebookGroup[];
}) {
  const {host} = useApp();
  const newNotebookButton = useRef<HTMLButtonElement>(null);
  const creationProblemId = useId();
  const listProblemId = useId();
  const listProblems = groups.flatMap((entry, index) =>
    entry.notebooks.isError ? [{message: entry.notebooks.error.message, id: `${listProblemId}-${index}`}] : []
  );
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
          creationProblemId={creationProblemId}
          listProblems={listProblems}
        />
        <OpenNotebookFile
          key={currentId === undefined ? 'home' : `notebook:${currentId}`}
          host={host}
          presentation="button"
          problemId={creationProblemId}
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
      {host.notebookGroups === undefined || host.notebookGroups.length === 0 ? (
        <NotebookRows
          currentId={groups[0].currentId}
          notebooks={groups[0].notebooks}
          newNotebookButton={newNotebookButton}
          onRemove={groups[0].onRemove}
          problemId={`${listProblemId}-0`}
        />
      ) : (
        <div className={notebooksSection}>
          {groups.map((entry, index) => (
            <GroupedNotebookRows
              key={entry.group.key}
              entry={entry}
              newNotebookButton={newNotebookButton}
              problemId={`${listProblemId}-${index}`}
            />
          ))}
        </div>
      )}
      <div className={corner}>
        {host.slots?.corner}
        <SettingsCorner />
      </div>
    </>
  );
}

function SettingsCorner() {
  const {openSettings} = useApp();
  const isHydrated = useIsHydrated();
  return (
    <IconButton
      glyph={settingsGlyph}
      label="Settings"
      isDisabled={!isHydrated}
      variant="quiet"
      onPress={event => {
        // A drawer still sliding in moves under this press, and focus must not scroll it.
        if (event.target instanceof HTMLElement) {
          event.target.focus({preventScroll: true});
        }
        openSettings();
      }}
    />
  );
}

function NewNotebookButton({
  buttonRef,
  creationProblemId,
  listProblems
}: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  creationProblemId: string;
  /** What the notebook lists below already say is wrong, so a failure they show isn't drawn twice. */
  listProblems: readonly ListProblem[];
}) {
  const {host} = useApp();
  const refusal = useCreationRefusal(host.store);
  const problemId = useId();
  const {error, isStarting, start} = useNotebookCreation(host);
  const shownBelow = listProblems.find(listProblem => listProblem.message === error);
  const descriptionId = computeCreationDescriptionId({
    refusal,
    error,
    shownBelow,
    problemId,
    creationProblemId
  });
  const isHydrated = useIsHydrated();
  // A failure the list already shows draws nothing new, so the press is answered aloud instead.
  const startAndSpeak = async (): Promise<void> => {
    const failure = await start();
    if (failure !== undefined && listProblems.some(listProblem => listProblem.message === failure)) {
      announce(failure);
    }
  };
  return (
    <>
      <Button
        ref={buttonRef}
        variant="quiet"
        isPending={isStarting}
        isDisabled={!isHydrated}
        aria-disabled={refusal !== undefined || undefined}
        aria-describedby={descriptionId}
        onPress={() => void startAndSpeak()}
      >
        <Icon glyph={addGlyph} size="label" />
        New notebook
      </Button>
      {refusal === undefined && error !== undefined && shownBelow === undefined && (
        <p id={problemId} className={problem} role="alert">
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
  onRemove,
  problemId
}: {
  currentId: string | undefined;
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
  newNotebookButton: RefObject<HTMLButtonElement | null>;
  onRemove: (id: string) => Promise<void>;
  problemId: string;
}) {
  const {host} = useApp();
  const headingId = useId();
  const listId = useId();
  const templateId = useId();
  const list = useRef<HTMLUListElement>(null);
  const remove = useNotebookRowRemoval(
    host,
    host.store,
    undefined,
    currentId,
    undefined,
    notebooks,
    list,
    newNotebookButton,
    onRemove
  );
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
      {computeNotebookListProblem(notebooks, problemId)}
      {computeNotebookListEmpty(notebooks)}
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
                <NotebookMenu notebook={summary} store={host.store} ownerKey={undefined} onRemove={remove} />
              </Suspense>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function GroupedNotebookRows({
  entry,
  newNotebookButton,
  problemId
}: {
  entry: SidebarNotebookGroup;
  newNotebookButton: RefObject<HTMLButtonElement | null>;
  problemId: string;
}) {
  const {host} = useApp();
  const {group, currentId, notebooks, onRemove} = entry;
  const pathname = host.usePathname();
  const selectedId = currentId !== undefined && group.edit(currentId) === pathname ? currentId : undefined;
  const headingId = useId();
  const listId = useId();
  const templateId = useId();
  const sectionId = useId();
  const list = useRef<HTMLUListElement>(null);
  const section = useRef<HTMLElement>(null);
  const remove = useNotebookRowRemoval(
    host,
    group.store,
    group.ownerKey,
    selectedId,
    pathname,
    notebooks,
    list,
    newNotebookButton,
    onRemove
  );
  const isHidden = group.hideWhenEmpty === true && (notebooks.isPending || notebooks.data?.length === 0);
  // The first-paint script may have unhidden the server's initially hidden section.
  useLayoutEffect(() => {
    if (section.current !== null && !notebooks.isPending) {
      section.current.hidden = isHidden;
    }
  }, [isHidden, notebooks.isPending]);
  return (
    <section
      ref={section}
      id={sectionId}
      aria-labelledby={headingId}
      hidden={isHidden}
      suppressHydrationWarning
    >
      <NotebookGroupHeading group={group} headingId={headingId} />
      {computeNotebookListProblem(notebooks, problemId)}
      {computeNotebookListEmpty(notebooks)}
      <GroupedNotebookList
        entry={entry}
        selectedId={selectedId}
        listId={listId}
        templateId={templateId}
        sectionId={sectionId}
        list={list}
        onRemove={remove}
      />
    </section>
  );
}

function NotebookGroupHeading({group, headingId}: {group: NotebookGroup; headingId: string}) {
  return (
    <div className={groupHeading}>
      {group.glyph !== undefined && <Icon glyph={group.glyph} size="label" />}
      <h2 id={headingId}>{group.label}</h2>
      {group.info !== undefined && (
        <IconButton
          glyph={infoGlyph}
          activeGlyph={infoFilledGlyph}
          label={`About ${group.label}`}
          tip={group.info}
          variant="inline"
          size="sm"
        />
      )}
    </div>
  );
}

function GroupedNotebookList({
  entry,
  selectedId,
  listId,
  templateId,
  sectionId,
  list,
  onRemove
}: {
  entry: SidebarNotebookGroup;
  selectedId: string | undefined;
  listId: string;
  templateId: string;
  sectionId: string;
  list: RefObject<HTMLUListElement | null>;
  onRemove: (id: string) => Promise<void>;
}) {
  const {host} = useApp();
  const {group, notebooks} = entry;
  const storageKey = group.store.keptListStorageKey;
  const editPath = group.edit(PATH_ID_MARKER);
  if (storageKey !== undefined && !editPath.includes(PATH_ID_MARKER)) {
    throw new Error('Notebook edit paths must retain the notebook id for the saved sidebar rows.');
  }
  const Script = host.Script;
  if (notebooks.isPending) {
    return (
      <>
        <ul id={listId} aria-busy dangerouslySetInnerHTML={{__html: ''}} suppressHydrationWarning />
        {storageKey !== undefined && (
          <>
            <template id={templateId}>
              <li className={`${row} ${groupRow}`}>
                <Link href={editPath}>Notebook</Link>
                <span className={statusDot()} aria-hidden="true" />
                <span className={screenReaderOnly} />
                <NotebookRowMenuStandIn />
              </li>
            </template>
            <Script>
              {computeGroupSnapshotScript({
                storageKey,
                listId,
                templateId,
                sectionId,
                currentId: selectedId,
                editPath,
                marker: PATH_ID_MARKER,
                ownerKey: group.ownerKey,
                hideWhenEmpty: group.hideWhenEmpty === true,
                statusClasses: {
                  accent: statusDot({tone: 'accent'}),
                  warning: statusDot({tone: 'warning'}),
                  muted: statusDot({tone: 'muted'})
                }
              })}
            </Script>
          </>
        )}
      </>
    );
  }
  return (
    <ul ref={list}>
      {notebooks.data?.map(summary => (
        <GroupedNotebookRow
          key={summary.id}
          summary={summary}
          entry={entry}
          selectedId={selectedId}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
}

function GroupedNotebookRow({
  summary,
  entry,
  selectedId,
  onRemove
}: {
  summary: NotebookSummary;
  entry: SidebarNotebookGroup;
  selectedId: string | undefined;
  onRemove: (id: string) => Promise<void>;
}) {
  const descriptionId = useId();
  const description = [summary.status?.label, summary.description]
    .filter(value => value !== undefined)
    .join(' ');
  return (
    <li className={`${row} ${groupRow}`} data-current={summary.id === selectedId}>
      <Link
        href={entry.group.edit(summary.id)}
        data-notebook-id={summary.id}
        aria-current={summary.id === selectedId ? 'page' : undefined}
        aria-describedby={description === '' ? undefined : descriptionId}
      >
        {describeNotebookTitle(summary.title)}
      </Link>
      {summary.status !== undefined && (
        <span
          className={statusDot({tone: summary.status.tone})}
          data-tone={summary.status.tone}
          aria-hidden="true"
        />
      )}
      {description !== '' && (
        <span className={screenReaderOnly} id={descriptionId}>
          {description}
        </span>
      )}
      <Suspense fallback={<NotebookRowMenuStandIn />}>
        <NotebookMenu
          notebook={summary}
          store={entry.group.store}
          ownerKey={entry.group.ownerKey}
          onRemove={onRemove}
        />
      </Suspense>
    </li>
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
const groupHeading = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'row.gap',
  paddingBlock: 'row.headingTop',
  fontSize: 'row.heading',
  fontWeight: 'current',
  color: 'text.muted'
});
const groupRow = css({
  position: 'relative',
  '@media (hover: hover) and (pointer: fine)': {
    '& > span:last-child:not([data-has-result])': {visibility: 'hidden'},
    '&:hover > span:last-child, &:focus-within > span:last-child, &:has([aria-expanded="true"]) > span:last-child':
      {visibility: 'visible'},
    '&:hover [data-tone], &:focus-within [data-tone], &:has([aria-expanded="true"]) [data-tone], &:has([data-has-result]) [data-tone]':
      {
        visibility: 'hidden'
      }
  }
});
const statusDot = cva({
  base: {
    position: 'absolute',
    insetInlineEnd: 'none',
    top: 'floating.center',
    width: 'control.sm',
    height: 'control.sm',
    transform: 'translateY(-50%)',
    display: 'grid',
    placeItems: 'center',
    pointerEvents: 'none',
    _before: {
      content: '""',
      width: 'radio.dot',
      height: 'radio.dot',
      borderRadius: 'circle',
      backgroundColor: 'currentColor'
    },
    _pointerCoarse: {visibility: 'hidden'}
  },
  variants: {
    tone: {
      accent: {color: 'accent'},
      warning: {color: 'warning'},
      muted: {color: 'text.muted'}
    }
  }
});
const screenReaderOnly = css({srOnly: true});
const emptyLine = css({fontSize: 'row', color: 'text.muted'});
const problem = css({fontSize: 'hint', color: 'danger'});

/*
 * Helpers.
 */

/** @sideEffect Creates in the owning store and navigates only while its route stays current. */
function useNotebookCreation(host: EditorHost) {
  const pathname = host.usePathname();
  const [error, setError] = useState<string | undefined>(undefined);
  const [, setAdmissionCheck] = useState(0);
  const [isStarting, setIsStarting] = useState(false);
  const [owner, setOwner] = useState(() => ({host, store: host.store, pathname}));
  const currentOwner = useRef<typeof owner | undefined>(undefined);
  const starting = useRef(false);
  if (owner.host !== host || owner.store !== host.store || owner.pathname !== pathname) {
    setOwner({host, store: host.store, pathname});
    setIsStarting(false);
    setError(undefined);
  }
  useLayoutEffect(() => {
    currentOwner.current = owner;
    starting.current = false;
    return () => {
      currentOwner.current = undefined;
    };
  }, [owner]);
  /** Resolves to the failure it showed, if any. */
  const start = async (): Promise<string | undefined> => {
    if (starting.current) {
      return undefined;
    }
    setError(undefined);
    try {
      const currentRefusal = owner.store.readCreationRefusal?.();
      if (currentRefusal !== undefined) {
        setAdmissionCheck(value => value + 1);
        return undefined;
      }
      starting.current = true;
      setIsStarting(true);
      const {id} = await owner.store.create();
      if (currentOwner.current === owner) {
        owner.host.navigate(owner.host.paths.edit(id));
      }
      return undefined;
    } catch (caught) {
      if (currentOwner.current !== owner) {
        return undefined;
      }
      const failure = caught instanceof Error ? caught.message : String(caught);
      setError(failure);
      return failure;
    } finally {
      if (currentOwner.current === owner) {
        starting.current = false;
        setIsStarting(false);
      }
    }
  };
  return {error, isStarting, start};
}

/** Points New notebook at whichever sentence says why it failed or can't start. */
function computeCreationDescriptionId({
  refusal,
  error,
  shownBelow,
  problemId,
  creationProblemId
}: {
  refusal: string | undefined;
  error: string | undefined;
  shownBelow: ListProblem | undefined;
  problemId: string;
  creationProblemId: string;
}): string | undefined {
  if (refusal !== undefined) {
    return creationProblemId;
  }
  if (shownBelow !== undefined) {
    return shownBelow.id;
  }
  if (error !== undefined) {
    return problemId;
  }
  return undefined;
}

function computeNotebookListProblem(
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>,
  problemId: string
) {
  if (!notebooks.isError) {
    return undefined;
  }
  return (
    <p id={problemId} className={problem} role="alert">
      {notebooks.error.message}
    </p>
  );
}

function computeNotebookListEmpty(notebooks: UseQueryResult<readonly NotebookSummary[], Error>) {
  if (notebooks.data?.length !== 0) {
    return undefined;
  }
  return <p className={emptyLine}>Your notebooks show up here.</p>;
}

/**
 * Focus belongs to the surviving list, separately from the shell that owns the storage write.
 * @sideEffect Restores focus after the removed row retires.
 */
function useNotebookRowRemoval(
  host: EditorHost,
  store: NotebookStore,
  ownerKey: string | undefined,
  currentId: string | undefined,
  pathname: string | undefined,
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>,
  list: RefObject<HTMLUListElement | null>,
  newNotebookButton: RefObject<HTMLButtonElement | null>,
  onRemove: (id: string) => Promise<void>
): (id: string) => Promise<void> {
  const owner = useRef<NotebookListOwner | undefined>(undefined);
  const pendingFocus = useRef<RemovedNotebookFocus | undefined>(undefined);
  const [focusRevision, advanceFocus] = useState(0);
  useLayoutEffect(() => {
    owner.current = {currentId: undefined, pathname: undefined, rows: undefined};
    pendingFocus.current = undefined;
    return () => {
      owner.current = undefined;
    };
  }, [host, store, ownerKey]);
  useLayoutEffect(() => {
    if (owner.current !== undefined) {
      owner.current.currentId = currentId;
      owner.current.pathname = pathname;
      owner.current.rows = notebooks.data;
    }
  }, [host, store, ownerKey, currentId, pathname, notebooks.data]);
  useEffect(() => {
    const focus = pendingFocus.current;
    if (focus === undefined) {
      return;
    }
    if (focus.owner !== owner.current || focus.currentId !== currentId || focus.pathname !== pathname) {
      pendingFocus.current = undefined;
      return;
    }
    if (notebooks.data === undefined || notebooks.data.some(notebook => notebook.id === focus.id)) {
      return;
    }
    restoreRemovedNotebookFocus(focus, list.current, newNotebookButton.current);
    pendingFocus.current = undefined;
  }, [currentId, pathname, focusRevision, notebooks.data, list, newNotebookButton]);
  return async id => {
    const current = owner.current;
    if (current === undefined) {
      throw new Error('Deleting a notebook needs its current notebook list.');
    }
    const startingId = current.currentId;
    const startingPathname = current.pathname;
    const nextId = computeNextNotebookId(current.rows, id);
    const dialog = document.activeElement?.closest('[role="alertdialog"]') ?? undefined;
    await onRemove(id);
    if (owner.current !== current) {
      return;
    }
    if (
      current.currentId !== id &&
      current.currentId === startingId &&
      current.pathname === startingPathname
    ) {
      pendingFocus.current = {
        owner: current,
        id,
        nextId,
        currentId: startingId,
        pathname: startingPathname,
        dialog
      };
      advanceFocus(revision => revision + 1);
    }
  };
}

function computeNextNotebookId(rows: readonly NotebookSummary[] | undefined, id: string): string | undefined {
  const index = rows?.findIndex(notebook => notebook.id === id) ?? -1;
  return index < 0 ? undefined : rows?.[index + 1]?.id;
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

function computeGroupSnapshotScript(config: GroupSnapshotConfig): string {
  const serialized = JSON.stringify(config)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return `(${drawGroupSnapshotRows.toString()})(${serialized}, ${drawSnapshotRows.toString()}, ${describeNotebookTitle.toString()}, ${checkIsSnapshotSummary.toString()}, ${readGroupSnapshotRows.toString()}, ${checkIsGroupSnapshotCache.toString()}, ${decorateGroupSnapshotRow.toString()}, ${checkIsSnapshotStatus.toString()});`;
}

/** @sideEffect Paints only the cache belonging to this group. */
function drawGroupSnapshotRows(
  config: GroupSnapshotConfig,
  drawRows: typeof drawSnapshotRows,
  describeTitle: typeof describeNotebookTitle,
  checkSummary: typeof checkIsSnapshotSummary,
  readRows: typeof readGroupSnapshotRows,
  checkCache: typeof checkIsGroupSnapshotCache,
  decorateRow: typeof decorateGroupSnapshotRow,
  checkStatus: typeof checkIsSnapshotStatus
): void {
  const summaries = readRows(config, checkCache)?.filter(checkSummary);
  if (summaries === undefined) {
    return;
  }
  drawRows(config, describeTitle, () => summaries, checkSummary);
  const list = document.getElementById(config.listId);
  const section = document.getElementById(config.sectionId);
  if (list === null || section === null) {
    throw new Error('Saved sidebar rows need their rendered group.');
  }
  for (const [index, summary] of summaries.entries()) {
    decorateRow(list.children.item(index), summary, index, config, checkStatus);
  }
  if (config.hideWhenEmpty && summaries.length > 0) {
    section.hidden = false;
  }
}

/** @sideEffect Reads only the cache belonging to the group's current owner. */
function readGroupSnapshotRows(
  config: GroupSnapshotConfig,
  checkCache: typeof checkIsGroupSnapshotCache
): readonly unknown[] | undefined {
  try {
    const text = window.localStorage.getItem(config.storageKey);
    const value: unknown = text === null ? undefined : JSON.parse(text);
    if (config.ownerKey === undefined) {
      return Array.isArray(value) ? value : undefined;
    }
    return checkCache(value, config.ownerKey) ? value.entries : undefined;
  } catch {
    return undefined;
  }
}

function checkIsGroupSnapshotCache(
  value: unknown,
  ownerKey: string
): value is {readonly entries: readonly unknown[]} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'ownerKey' in value &&
    value.ownerKey === ownerKey &&
    'entries' in value &&
    Array.isArray(value.entries)
  );
}

/** @sideEffect Adds escaped status and description text to a painted row. */
function decorateGroupSnapshotRow(
  entry: Element | null,
  summary: NotebookSummary,
  index: number,
  config: GroupSnapshotConfig,
  checkStatus: typeof checkIsSnapshotStatus
): void {
  if (!(entry instanceof HTMLElement)) {
    throw new Error('Saved sidebar rows need their rendered row.');
  }
  const link = entry.querySelector('a');
  const dot = entry.querySelector<HTMLElement>('[aria-hidden="true"]');
  const description = entry.querySelector<HTMLElement>('span:not([aria-hidden])');
  if (link === null || dot === null || description === null) {
    throw new Error('Saved sidebar rows need their status and description.');
  }
  const status = summary.status;
  const validStatus = checkStatus(status);
  if (validStatus) {
    dot.dataset.tone = status.tone;
    dot.className = config.statusClasses[status.tone];
  } else {
    dot.remove();
  }
  const text = [
    validStatus ? status.label : undefined,
    typeof summary.description === 'string' ? summary.description : undefined
  ]
    .filter(value => value !== undefined)
    .join(' ');
  if (text !== '') {
    description.id = `${config.listId}-description-${index}`;
    description.textContent = text;
    link.setAttribute('aria-describedby', description.id);
  }
}

function checkIsSnapshotStatus(value: unknown): value is NonNullable<NotebookSummary['status']> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'label' in value &&
    typeof value.label === 'string' &&
    'tone' in value &&
    (value.tone === 'accent' || value.tone === 'warning' || value.tone === 'muted')
  );
}
