import type {UseQueryResult} from '@tanstack/react-query';
import {
  Button,
  HoverDescription,
  Icon,
  IconButtonStandIn,
  InfoTip,
  Link,
  LinkProvider,
  moreHorizontalGlyph,
  StatusDot,
  Toggletip,
  createLazyPart,
  useIsHydrated,
  useNeededPart
} from '@typerionlabs/ui';
import {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {KeyboardEvent, ReactNode, RefObject} from 'react';
import {flushSync} from 'react-dom';

import {useApp} from '#/AppProvider.tsx';
import {computeNotebookListFailure} from '#/lib/notebookList.ts';
import type {NotebookMenuProps} from '#/NotebookMenu.tsx';
import {OpenNotebookButton} from '#/OpenNotebookRow.tsx';
import {SettingsCorner} from '#/SettingsCorner.tsx';
import {SidebarBrand} from '#/SidebarBrand.tsx';
import {SidebarNewNotebookButton} from '#/SidebarNewNotebookButton.tsx';
import {SidebarPendingRows} from '#/SidebarPendingRows.tsx';
import {
  brandRow,
  actions,
  routes,
  routeLink,
  appCorner,
  corner,
  settingsCorner,
  notebooksSection,
  listHeading,
  rows,
  emptyRow,
  row,
  groupHeading,
  groupGlyph,
  groupFailureTrigger,
  groupRow,
  statusDot,
  screenReaderOnly,
  problem
} from '#/sidebarStyles.ts';
import {useAppDispatch, useAppSelector} from '#/state/app.ts';
import {drawerNavigated, selectIsDrawerOpen} from '#/state/chrome.ts';
import type {
  EditorHost,
  NotebookGroup,
  NotebookListFailure,
  NotebookStore,
  NotebookSummary
} from '#/types/host.ts';
import type {SidebarNotebookGroup} from '#/types/sidebar.ts';
import {css, cx} from '#styled-system/css/index.js';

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
  readonly lineClasses: {readonly title: string; readonly detail: string};
};

type GroupSnapshotConfig = SnapshotConfig & {
  readonly ownerKey: string | undefined;
  readonly sectionId: string;
  readonly hideWhenEmpty: boolean;
  readonly fallbackStorageKey: string | undefined;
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
type GroupedNotebookListProps = {
  entry: SidebarNotebookGroup;
  selectedId: string | undefined;
  listId: string;
  templateId: string;
  sectionId: string;
  list: RefObject<HTMLUListElement | null>;
  onRemove: (id: string) => Promise<void>;
};

/*
 * Constants.
 */

/** Up and Down move from row to row, without wrapping at either end. */
const ROW_STEPS: Readonly<Record<string, 1 | -1>> = {ArrowDown: 1, ArrowUp: -1};
const PATH_ID_MARKER = 'typerionidmarker';
/** Every row's menu, whose stand-in holds its place, and a press on it, until the code arrives. */
const NOTEBOOK_MENU = createLazyPart(() => import('#/NotebookMenu.tsx').then(module => module.NotebookMenu));

/*
 * Components.
 */

/** The same notebooks and actions inhabit the column and the phone drawer. */
export function SidebarContents({
  control,
  currentId,
  groups
}: {
  control: ReactNode;
  currentId: string | undefined;
  groups: readonly SidebarNotebookGroup[];
}) {
  const {host} = useApp();
  const dispatch = useAppDispatch();
  const isDrawerOpen = useAppSelector(selectIsDrawerOpen);
  const newNotebookButton = useRef<HTMLButtonElement>(null);
  const creationProblemId = useId();
  const listProblemId = useId();
  const listProblems = groups.flatMap((entry, index) =>
    entry.notebooks.isError ? [{message: entry.notebooks.error.message, id: `${listProblemId}-${index}`}] : []
  );
  return (
    <>
      <div className={brandRow}>
        {control}
        <LinkProvider
          navigate={href => {
            const destination = host.paths.resolveHome?.() ?? href;
            if (isDrawerOpen) {
              // Route scroll restoration can interrupt a sheet's animated exit.
              flushSync(() => dispatch(drawerNavigated()));
            }
            host.navigate(destination);
          }}
        >
          <SidebarBrand home={host.paths.home} />
        </LinkProvider>
      </div>
      <div className={actions}>
        <SidebarNewNotebookButton
          key={currentId === undefined ? 'new:home' : `new:notebook:${currentId}`}
          buttonRef={newNotebookButton}
          creationProblemId={creationProblemId}
          listProblems={listProblems}
        />
        <OpenNotebookButton
          key={currentId === undefined ? 'home' : `notebook:${currentId}`}
          host={host}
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
      {groups.map(entry =>
        entry.removalProblem === undefined ? undefined : (
          <p key={entry.group.key} className={problem} role="alert">
            {entry.removalProblem}
          </p>
        )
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
      {host.slots?.corner === undefined ? (
        <div className={cx(corner, settingsCorner)}>
          <SettingsCorner />
        </div>
      ) : (
        <div className={cx(corner, appCorner)}>{host.slots.corner}</div>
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
  const isHydrated = useIsHydrated();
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
    <section className={notebooksSection} aria-labelledby={headingId} aria-busy={notebooks.isPending}>
      <h2 className={listHeading} id={headingId}>
        Notebooks
      </h2>
      {computeNotebookListProblem(notebooks, problemId)}
      {notebooks.isPending ? (
        <>
          <ul
            className={rows}
            id={listId}
            aria-busy
            dangerouslySetInnerHTML={{__html: ''}}
            suppressHydrationWarning
          />
          {storageKey !== undefined && (
            <>
              <template id={templateId}>
                <li className={row}>
                  <Link href={editPath}>Notebook</Link>
                  <NotebookRowMenuStandIn
                    triggerId={computeRowMenuId(listId, PATH_ID_MARKER)}
                    earlyAction={editPath}
                  />
                </li>
              </template>
              <Script>
                {computeSnapshotRowsScript({
                  storageKey,
                  listId,
                  templateId,
                  currentId,
                  editPath,
                  marker: PATH_ID_MARKER,
                  lineClasses: LINE_CLASSES
                })}
              </Script>
            </>
          )}
        </>
      ) : (
        <ul className={rows} ref={list} onKeyDown={moveBetweenRows}>
          {(notebooks.data ?? (isHydrated ? host.store.readKeptList() : [])).map(summary => (
            <li className={row} key={summary.id} data-current={summary.id === currentId}>
              <Link
                href={host.paths.edit(summary.id)}
                data-notebook-id={summary.id}
                aria-current={summary.id === currentId ? 'page' : undefined}
              >
                <NotebookRowName summary={summary} />
              </Link>
              <NotebookRowMenu
                notebook={summary}
                store={host.store}
                ownerKey={undefined}
                onRemove={remove}
                triggerId={computeRowMenuId(listId, summary.id)}
                earlyAction={host.paths.edit(summary.id)}
              />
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
  const isHidden =
    group.hideWhenEmpty === true &&
    !notebooks.isError &&
    (notebooks.isPending || notebooks.data?.length === 0);
  // The first-paint script may have unhidden the server's initially hidden section.
  useLayoutEffect(() => {
    if (section.current !== null && !notebooks.isPending) {
      section.current.hidden = isHidden;
    }
  }, [isHidden, notebooks.isPending]);
  const failure = computeNotebookListFailure(group, notebooks);
  return (
    <section
      ref={section}
      id={sectionId}
      aria-labelledby={headingId}
      aria-busy={notebooks.isPending}
      hidden={isHidden}
      suppressHydrationWarning
    >
      <NotebookGroupHeading group={group} headingId={headingId} failure={failure} notebooks={notebooks} />
      {failure === undefined ? (
        computeNotebookListProblem(notebooks, problemId)
      ) : (
        <span id={problemId} hidden>
          {notebooks.error?.message}
        </span>
      )}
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

function NotebookGroupHeading({
  group,
  headingId,
  failure,
  notebooks
}: {
  group: NotebookGroup;
  headingId: string;
  failure: NotebookListFailure | undefined;
  notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
}) {
  const isHidden =
    group.hideWhenEmpty === true &&
    notebooks.isError &&
    (notebooks.data ?? group.store.readKeptList()).length === 0;
  if (isHidden && failure === undefined) {
    return (
      <h2 id={headingId} hidden>
        {group.label}
      </h2>
    );
  }
  return (
    <div className={groupHeading}>
      <NotebookGroupGlyph glyph={group.glyph} failure={failure} />
      <GroupLabel group={group} headingId={headingId} isHidden={isHidden} />
      {group.info !== undefined && <InfoTip label={`About ${group.label}`} tip={group.info} size="sm" />}
    </div>
  );
}

function GroupLabel({
  group,
  headingId,
  isHidden
}: {
  group: NotebookGroup;
  headingId: string;
  isHidden: boolean;
}) {
  if (group.labelDescription === undefined) {
    return (
      <h2 id={headingId} hidden={isHidden}>
        {group.label}
      </h2>
    );
  }
  return (
    <HoverDescription description={group.labelDescription}>
      {describedBy => (
        <h2 id={headingId} hidden={isHidden} aria-describedby={describedBy}>
          {group.label}
        </h2>
      )}
    </HoverDescription>
  );
}

function NotebookGroupGlyph({
  glyph,
  failure
}: {
  glyph: NotebookGroup['glyph'];
  failure: NotebookListFailure | undefined;
}) {
  if (failure === undefined && glyph === undefined) {
    return undefined;
  }
  return (
    <span className={groupGlyph}>
      {failure === undefined ? (
        <Icon glyph={glyph!} size="label" alignment="cap" />
      ) : (
        <Toggletip tip={failure.message}>
          <Button variant="quiet" size="sm" aria-label={failure.message} className={groupFailureTrigger}>
            <Icon glyph={failure.glyph} size="label" />
          </Button>
        </Toggletip>
      )}
    </span>
  );
}

function GroupedNotebookList(props: GroupedNotebookListProps) {
  const {entry, selectedId, listId, list, onRemove} = props;
  const {group, notebooks} = entry;
  const isHydrated = useIsHydrated();
  if (notebooks.isPending) {
    return <PendingGroupRows {...props} />;
  }
  return (
    <ul className={rows} ref={list} onKeyDown={moveBetweenRows}>
      {notebooks.data?.length === 0 && group.emptyMessage !== undefined && (
        <li className={cx(row, emptyRow)}>
          <span data-pending-title>{group.emptyMessage}</span>
        </li>
      )}
      {(notebooks.data ?? (isHydrated ? group.store.readKeptList() : [])).map(summary => (
        <GroupedNotebookRow
          key={summary.id}
          summary={summary}
          entry={entry}
          selectedId={selectedId}
          onRemove={onRemove}
          triggerId={computeRowMenuId(listId, summary.id)}
        />
      ))}
    </ul>
  );
}

function PendingGroupRows({
  entry,
  selectedId,
  listId,
  templateId,
  sectionId
}: Omit<GroupedNotebookListProps, 'list' | 'onRemove'>) {
  const {host} = useApp();
  const {group} = entry;
  const isHydrated = useIsHydrated();
  const storageKey = group.store.keptListStorageKey;
  const editPath = group.edit(PATH_ID_MARKER);
  if (storageKey !== undefined && !editPath.includes(PATH_ID_MARKER)) {
    throw new Error('Notebook edit paths must retain the notebook id for the saved sidebar rows.');
  }
  const Script = host.Script;
  return (
    <>
      <ul
        className={rows}
        id={listId}
        aria-busy
        dangerouslySetInnerHTML={{__html: ''}}
        suppressHydrationWarning
      />
      {(group.pendingRows === 'always' || (isHydrated && group.pendingRows !== 'none')) && (
        <SidebarPendingRows />
      )}
      {storageKey !== undefined && (
        <>
          <template id={templateId}>
            <li className={`${row} ${groupRow}`}>
              <Link href={editPath}>Notebook</Link>
              <span className={statusDot()} aria-hidden="true">
                <StatusDot />
              </span>
              <span className={screenReaderOnly} />
              <NotebookRowMenuStandIn
                triggerId={computeRowMenuId(listId, PATH_ID_MARKER)}
                earlyAction={editPath}
              />
            </li>
          </template>
          <Script>
            {computeGroupSnapshotScript(
              {
                storageKey,
                fallbackStorageKey: group.store.draftSnapshotKey,
                listId,
                templateId,
                sectionId,
                currentId: selectedId,
                editPath,
                marker: PATH_ID_MARKER,
                lineClasses: LINE_CLASSES,
                ownerKey: group.ownerKey,
                hideWhenEmpty: group.hideWhenEmpty === true,
                statusClasses: {
                  accent: statusDot({tone: 'accent'}),
                  warning: statusDot({tone: 'warning'}),
                  muted: statusDot({tone: 'muted'})
                }
              },
              group.store.snapshotAdmissionScript
            )}
          </Script>
        </>
      )}
    </>
  );
}

function GroupedNotebookRow({
  summary,
  entry,
  selectedId,
  onRemove,
  triggerId
}: {
  summary: NotebookSummary;
  entry: SidebarNotebookGroup;
  selectedId: string | undefined;
  onRemove: (id: string) => Promise<void>;
  triggerId: string;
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
        <NotebookRowName summary={summary} />
      </Link>
      {summary.status !== undefined && (
        <span
          className={statusDot({tone: summary.status.tone})}
          data-tone={summary.status.tone}
          aria-hidden="true"
        >
          <StatusDot />
        </span>
      )}
      {description !== '' && (
        <span className={screenReaderOnly} id={descriptionId}>
          {description}
        </span>
      )}
      <NotebookRowMenu
        notebook={summary}
        store={entry.group.store}
        ownerKey={entry.group.ownerKey}
        onRemove={onRemove}
        triggerId={triggerId}
        earlyAction={entry.group.edit(summary.id)}
      />
    </li>
  );
}

/** A row's title, with its detail on a line of its own when it has one. */
function NotebookRowName({summary}: {summary: NotebookSummary}) {
  if (summary.detail === undefined) {
    return describeNotebookTitle(summary.title);
  }
  return (
    <>
      <span className={LINE_CLASSES.title}>{describeNotebookTitle(summary.title)}</span>
      <span className={LINE_CLASSES.detail}>{summary.detail}</span>
    </>
  );
}

/**
 * A row's menu, or its stand-in until the menu's code arrives. A press on the stand-in once that code has
 * failed to load asks for it again, and the menu that arrives opens for that press.
 */
function NotebookRowMenu(
  props: NotebookMenuProps & {readonly triggerId: string; readonly earlyAction: string}
) {
  const [presses, setPresses] = useState(0);
  const {loaded: NotebookMenu} = useNeededPart(NOTEBOOK_MENU, true, {attempt: presses});
  if (NotebookMenu !== undefined) {
    return <NotebookMenu {...props} />;
  }
  return (
    <NotebookRowMenuStandIn
      triggerId={props.triggerId}
      earlyAction={props.earlyAction}
      title={describeNotebookTitle(props.notebook.title)}
      onPress={() => setPresses(count => count + 1)}
    />
  );
}

/** The real menu, not its temporary face, owns adoption of the recorded press. */
function NotebookRowMenuStandIn({
  triggerId,
  earlyAction,
  title = 'Notebook',
  onPress
}: {
  triggerId: string;
  earlyAction: string;
  title?: string;
  onPress?: () => void;
}) {
  return (
    <IconButtonStandIn
      id={triggerId}
      earlyAction={earlyAction}
      onPress={onPress}
      glyph={moreHorizontalGlyph}
      label={`More for ${title}`}
      variant="quiet"
      size="sm"
    />
  );
}

/*
 * Styles.
 */

/**
 * A row with a detail names it on a second, muted line, each line cut short on its own. Kept beside the
 * rows that use it, so pages without the sidebar never load it.
 */
const rowLine = css({display: 'block', overflow: 'hidden', textOverflow: 'ellipsis'});
const rowDetail = css({fontSize: 'hint', color: 'text.muted', _highContrast: {color: 'text'}});
const LINE_CLASSES = {title: rowLine, detail: cx(rowLine, rowDetail)};

/*
 * Hooks.
 */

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
    await onRemove(id);
  };
}

/*
 * Helpers.
 */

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

/**
 * Moves focus to the next or previous row's link, from anywhere in a row, as in a list a reader scans.
 * A control that answers the key itself, such as a menu's trigger, keeps it.
 * @sideEffect Moves focus.
 */
function moveBetweenRows(event: KeyboardEvent<HTMLUListElement>): void {
  const step = ROW_STEPS[event.key];
  if (step === undefined || event.defaultPrevented) {
    return;
  }
  const rows = [...event.currentTarget.children];
  const at = rows.findIndex(row => row.contains(document.activeElement));
  const next = rows[at + step]?.querySelector<HTMLElement>('[data-notebook-id]');
  if (at === -1 || next === null || next === undefined) {
    return;
  }
  event.preventDefault();
  next.focus();
}

function describeNotebookTitle(title: string): string {
  return title.trim() === '' ? 'Untitled' : title;
}

function computeSnapshotRowsScript(config: SnapshotConfig): string {
  const serialized = JSON.stringify(config)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return `(${drawSnapshotRows.toString()})(${serialized}, ${describeNotebookTitle.toString()}, ${readSnapshotRows.toString()}, ${checkIsSnapshotSummary.toString()}, ${paintSnapshotRowName.toString()});`;
}

/** @sideEffect Writes a painted row's title, and its detail on a line of its own when it has one. */
function paintSnapshotRowName(
  link: HTMLAnchorElement,
  summary: NotebookSummary,
  describeTitle: typeof describeNotebookTitle,
  lineClasses: SnapshotConfig['lineClasses']
): void {
  link.textContent = describeTitle(summary.title);
  if (typeof summary.detail !== 'string') {
    return;
  }
  const title = document.createElement('span');
  const detail = document.createElement('span');
  title.textContent = link.textContent;
  title.className = lineClasses.title;
  detail.textContent = summary.detail;
  detail.className = lineClasses.detail;
  link.replaceChildren(title, detail);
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
  checkSummary: typeof checkIsSnapshotSummary,
  paintName: typeof paintSnapshotRowName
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
  const templateRow = template.content.firstElementChild;
  if (!(templateRow instanceof HTMLElement)) {
    throw new Error('Saved sidebar rows need a rendered notebook link.');
  }
  for (const summary of summaries) {
    if (!checkSummary(summary)) {
      continue;
    }
    const entry = templateRow.cloneNode(true) as HTMLElement;
    const link = entry.querySelector('a');
    if (link === null) {
      throw new Error('Saved sidebar rows need a rendered notebook link.');
    }
    entry.dataset.current = String(summary.id === config.currentId);
    const menu = entry.querySelector('button');
    const editHref = config.editPath.replace(config.marker, encodeURIComponent(summary.id));
    menu?.setAttribute('id', menu.id.replace(config.marker, summary.id));
    menu?.setAttribute('aria-label', `More for ${describeTitle(summary.title)}`);
    menu?.setAttribute('data-early-action', editHref);
    link.href = editHref;
    paintName(link, summary, describeTitle, config.lineClasses);
    if (summary.id === config.currentId) {
      link.setAttribute('aria-current', 'page');
    }
    list.appendChild(entry);
  }
}

function computeGroupSnapshotScript(config: GroupSnapshotConfig, admissionScript?: string): string {
  const serialized = JSON.stringify(config)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return `(${drawGroupSnapshotRows.toString()})(${serialized}, ${drawSnapshotRows.toString()}, ${describeNotebookTitle.toString()}, ${checkIsSnapshotSummary.toString()}, ${readGroupSnapshotRows.toString()}, ${isOwnedNotebookListCache.toString()}, ${decorateGroupSnapshotRow.toString()}, ${checkIsSnapshotStatus.toString()}, ${watchSnapshotAccess.toString()}, ${paintSnapshotRowName.toString()}, ${admissionScript ?? 'undefined'});`;
}

/** @sideEffect Paints only the cache belonging to this group. */
function drawGroupSnapshotRows(
  config: GroupSnapshotConfig,
  drawRows: typeof drawSnapshotRows,
  describeTitle: typeof describeNotebookTitle,
  checkSummary: typeof checkIsSnapshotSummary,
  readRows: typeof readGroupSnapshotRows,
  checkCache: typeof isOwnedNotebookListCache,
  decorateRow: typeof decorateGroupSnapshotRow,
  checkStatus: typeof checkIsSnapshotStatus,
  watchAccess: typeof watchSnapshotAccess,
  paintName: typeof paintSnapshotRowName,
  admit: (id?: string) => boolean = () => true
): void {
  const summaries = readRows(config, checkCache)?.filter(
    (value): value is NotebookSummary => checkSummary(value) && admit(value.id)
  );
  if (summaries === undefined) {
    return;
  }
  drawRows(config, describeTitle, () => summaries, checkSummary, paintName);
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
  const entries = Array.from(list.children);
  watchAccess(
    list,
    () => summaries.every(summary => admit(summary.id)),
    () => {
      for (const [index, summary] of summaries.entries()) {
        if (!admit(summary.id)) {
          entries[index]?.remove();
        }
      }
    }
  );
}

/** @sideEffect Reads only the cache belonging to the group's current owner. */
function readGroupSnapshotRows(
  config: GroupSnapshotConfig,
  checkCache: typeof isOwnedNotebookListCache
): readonly unknown[] | undefined {
  try {
    const primary = window.localStorage.getItem(config.storageKey);
    const text =
      primary ??
      (config.ownerKey === undefined && config.fallbackStorageKey !== undefined
        ? window.localStorage.getItem(config.fallbackStorageKey)
        : null);
    const value: unknown = text === null ? undefined : JSON.parse(text);
    if (config.ownerKey === undefined) {
      return Array.isArray(value) ? value : undefined;
    }
    return checkCache(value, config.ownerKey) ? value.entries : undefined;
  } catch {
    return undefined;
  }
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
  const dot = entry.querySelector<HTMLElement>(':scope > [aria-hidden="true"]');
  const description = entry.querySelector<HTMLElement>(':scope > span:not([aria-hidden])');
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

function computeRowMenuId(listId: string, notebookId: string): string {
  return `${listId}-${notebookId}-menu`;
}

/** Narrows an owner-bound cache envelope before its notebook summaries are checked. */
export function isOwnedNotebookListCache(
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
/**
 * Self-contained so inline painters share the same revocation lifecycle.
 * @sideEffect Listens to storage and page restoration.
 */
export function watchSnapshotAccess(root: HTMLElement, check: () => boolean, clear: () => void): void {
  const refresh = () => {
    if (!root.isConnected) {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', refresh);
      return;
    }
    if (!check()) {
      clear();
    }
  };
  window.addEventListener('storage', refresh);
  window.addEventListener('pageshow', refresh);
}
