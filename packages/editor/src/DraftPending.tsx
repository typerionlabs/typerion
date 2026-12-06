import {
  Button,
  chevronDownGlyph,
  Icon,
  packageGlyph,
  playGlyph,
  Skeleton,
  useIsHydrated
} from '@typerionlabs/ui';
import {historyGlyph} from '@typerionlabs/ui/history-glyph';
import {useContext, useId} from 'react';

import {useApp} from '#/AppProvider.tsx';
import type {SaveState} from '#/draftSaver.ts';
import {draftTitle} from '#/draftTitle.styles.ts';
import {HERO_PLACEHOLDERS} from '#/heroPlaceholders.ts';
import {HistoryContext, HistoryMount} from '#/HistoryPanel.tsx';
import {CHECK_STATUS_ROW_SIZE} from '#/lib/checkStatusRow.ts';
import {computeDraftCellsReaderScript, readDraftCells} from '#/lib/draftCells.ts';
import {
  computeDraftHeadingKey,
  computeDraftHeadingReaderScript,
  readDraftHeading
} from '#/lib/draftHeading.ts';
import type {DraftHeading} from '#/lib/draftHeading.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {pageHeading} from '#/PageHeading.tsx';
import {computeReservedTimePainterScript, SaveStatus} from '#/SaveStatus.tsx';
import {isOwnedNotebookListCache, watchSnapshotAccess} from '#/SidebarContents.tsx';
import {draftPanelChanged} from '#/state/dependencies.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import type {PageAction} from '#/types/chrome.ts';
import type {EditorHost, NotebookStore} from '#/types/host.ts';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Types.
 */

type KeptSummary = {readonly title: string; readonly editedAt: number | undefined};

/*
 * Constants.
 */

const RESERVED_TIME_PAINTER = computeReservedTimePainterScript();
const HEADING_READER = computeDraftHeadingReaderScript();
const CELLS_READER = computeDraftCellsReaderScript();

const PENDING_ACTIONS: readonly PageAction[] = [
  {
    id: 'run-all',
    label: 'Run all, loading',
    glyph: playGlyph,
    shape: 'icon',
    isDisabled: true,
    onAction: refusePendingAction
  },
  {
    id: 'dependencies',
    label: 'Dependencies',
    glyph: packageGlyph,
    shape: 'icon',
    isDisabled: true,
    onAction: refusePendingAction
  }
];

const HISTORY_PENDING_ACTIONS: readonly PageAction[] = [
  ...PENDING_ACTIONS,
  {
    id: 'history',
    label: 'History',
    glyph: historyGlyph,
    shape: 'icon',
    isDisabled: true,
    onAction: refusePendingAction
  }
];

/*
 * Components.
 */

/** Keeps known notebook chrome in place while its text and prose renderer arrive. */
export function DraftPending({
  notebookId,
  store,
  notebook,
  saveState
}: {
  notebookId: string;
  store: NotebookStore;
  notebook?: {readonly title: string; readonly summary: string};
  saveState?: SaveState;
}) {
  const {host} = useApp();
  const tools = usePendingTools(notebookId, store);
  const isHydrated = useIsHydrated();
  const pendingId = useId();
  const pathname = host.usePathname();
  const group = host.notebookGroups?.find(
    entry => entry.store === store && entry.edit(notebookId) === pathname
  );
  const snapshotKey = computeDraftHeadingKey(store, notebookId);
  const presentation = readPendingPresentation(store, notebookId, snapshotKey, {isHydrated});
  const summary =
    group?.initialNotebooks?.find(entry => entry.id === notebookId) ??
    (isHydrated ? store.readKeptList().find(entry => entry.id === notebookId) : undefined);
  const {title, description} = computePendingHeading(notebook, presentation.heading, summary);
  const pendingLabel = title === undefined ? 'Opening notebook' : undefined;
  const markup = {__html: computeTitleMarkup(title)};
  const shownSummary = description === '' ? HERO_PLACEHOLDERS.summary : description;
  const summaryMarkup = {__html: escapePendingMarkup(shownSummary ?? '')};
  const cellsMarkup = {__html: presentation.cells};
  // A streamed heading can paint before the trailing script restores its cells.
  const hasPendingSnapshot =
    !isHydrated &&
    notebook === undefined &&
    (snapshotKey !== undefined || store.keptListStorageKey !== undefined);
  const Script = host.Script;
  const config = JSON.stringify({
    pendingId,
    notebookId,
    storageKey: store.keptListStorageKey,
    ownerKey: group?.ownerKey,
    snapshotKey,
    placeholders: HERO_PLACEHOLDERS
  })
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return (
    <div
      id={pendingId}
      className={contents}
      data-snapshot-pending={hasPendingSnapshot}
      suppressHydrationWarning
    >
      <PageFrame
        title={title ?? 'Notebook'}
        titleMenu={
          <span className={draftTitle.slot} data-draft-title>
            <Button
              variant="quiet"
              labelOverflow="truncates"
              className={draftTitle.button}
              data-pending-title-menu
              aria-label={pendingLabel}
              suppressHydrationWarning
              isDisabled
            >
              <span data-pending-title dangerouslySetInnerHTML={markup} suppressHydrationWarning />
              <Icon glyph={chevronDownGlyph} size="md" className={draftTitle.chevron} />
            </Button>
          </span>
        }
        status={
          <SaveStatus
            notebookId={notebookId}
            store={store}
            saveState={saveState}
            confirmedAt={summary?.editedAt}
          />
        }
        modes={{mode: 'edit', onModeChange: refusePendingAction, isDisabled: true}}
        actions={tools.actions}
        primary={computePendingPrimary(host.slots, notebookId, store)}
        beside={tools.beside}
        heading={
          <header className={pageHeading.column}>
            <h1
              className={cx(pageHeading.title, pendingTitle)}
              data-placeholder={title?.trim() === '' || undefined}
              aria-label={pendingLabel}
              suppressHydrationWarning
            >
              <span
                className={pageHeading.line}
                data-pending-title
                dangerouslySetInnerHTML={markup}
                suppressHydrationWarning
              />
            </h1>
            <p className={pageHeading.lede} data-width="full" data-lines="fields">
              <span
                className={pageHeading.line}
                data-pending-summary
                dangerouslySetInnerHTML={summaryMarkup}
                suppressHydrationWarning
              />
            </p>
          </header>
        }
      >
        <div className={pendingCells} aria-busy="true" aria-label="Notebook cells" role="region">
          <div
            data-pending-cells
            aria-hidden="true"
            inert
            dangerouslySetInnerHTML={cellsMarkup}
            suppressHydrationWarning
          />
          <div className={unknownCells}>
            <Skeleton shape="block" height="file.lines" className={pendingBlock} />
            <Skeleton shape="block" height="file.lines" className={pendingBlock} />
            <Skeleton shape="block" height="file.lines" className={pendingBlock} />
          </div>
        </div>
      </PageFrame>
      {hasPendingSnapshot && (
        <Script>{`(${paintKeptTitle.toString()})(${config}, ${isOwnedNotebookListCache.toString()}, ${findKeptSummary.toString()}, ${HEADING_READER}, ${RESERVED_TIME_PAINTER}, ${CELLS_READER}, ${watchSnapshotAccess.toString()}, ${computePendingHeading.toString()}, ${store.snapshotAdmissionScript ?? 'undefined'});`}</Script>
      )}
    </div>
  );
}

function PendingHostPanel({notebookId, store}: {notebookId: string; store: NotebookStore}) {
  const {host} = useApp();
  const open = useEditorSelector(state => state.dependencies?.panel);
  const dispatch = useEditorDispatch();
  const Panel = host.slots?.pendingDraftPanel;
  if (open !== 'host' || Panel === undefined) {
    return null;
  }
  return <Panel draft={{notebookId, store}} onClose={() => dispatch(draftPanelChanged(undefined))} />;
}

/*
 * Styles.
 */

const pendingTitle = css({'&[data-placeholder]': {color: 'text.muted'}});

const contents = css({
  display: 'contents',
  '@media (scripting: enabled)': {'&[data-snapshot-pending=true]': {visibility: 'hidden'}}
});
const pendingCells = css({
  display: 'block',
  '& [data-check-status-row]': CHECK_STATUS_ROW_SIZE
});
const unknownCells = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'notebook',
  '[data-pending-cells]:not(:empty) + &': {display: 'none'}
});
const pendingBlock = css({animation: 'none', opacity: 'inherit'});

/*
 * Hooks.
 */

function usePendingTools(notebookId: string, store: NotebookStore) {
  const {host} = useApp();
  const history = useContext(HistoryContext);
  return {
    actions: store.versions === undefined ? PENDING_ACTIONS : HISTORY_PENDING_ACTIONS,
    beside:
      history?.surface === undefined && host.slots?.pendingDraftPanel === undefined ? undefined : (
        <>
          <HistoryMount />
          <PendingHostPanel notebookId={notebookId} store={store} />
        </>
      )
  };
}

/*
 * Helpers.
 */

function computePendingPrimary(
  slots: EditorHost['slots'],
  notebookId: string,
  store: NotebookStore
): PageAction | undefined {
  const primary = slots?.pendingDraftAction?.({notebookId, store});
  return primary === undefined ? undefined : {...primary, isDisabled: true};
}

function computeTitleMarkup(title: string | undefined): string {
  if (title === undefined) {
    return '';
  }
  const shown = title.trim() === '' ? HERO_PLACEHOLDERS.title : title;
  return escapePendingMarkup(shown);
}

function escapePendingMarkup(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function refusePendingAction(): never {
  throw new Error('The notebook is still opening.');
}

/** @sideEffect Restores known notebook content before revealing its pending page. */
function paintKeptTitle(
  {
    pendingId,
    notebookId,
    storageKey,
    ownerKey,
    snapshotKey,
    placeholders
  }: {
    readonly pendingId: string;
    readonly notebookId: string;
    readonly storageKey?: string;
    readonly ownerKey?: string;
    readonly snapshotKey?: string;
    readonly placeholders: typeof HERO_PLACEHOLDERS;
  },
  checkCache: typeof isOwnedNotebookListCache,
  findSummary: typeof findKeptSummary,
  readHeading: (key: string | undefined) => DraftHeading | undefined,
  reserveTime: (root: HTMLElement, editedAt: number | undefined) => void,
  readCells: typeof readDraftCells,
  watchAccess: typeof watchSnapshotAccess,
  computeHeading: typeof computePendingHeading,
  admit: (id?: string) => boolean = () => true
): void {
  const root = document.getElementById(pendingId);
  if (root === null) {
    return;
  }
  if (!admit(notebookId)) {
    root.removeAttribute('data-snapshot-pending');
    return;
  }
  const snapshot = readHeading(snapshotKey);
  const summary = readListedSummary();
  const {title, description} = computeHeading(undefined, snapshot, summary);
  const cells = root.querySelector('[data-pending-cells]');
  if (cells !== null) {
    cells.innerHTML = readCells(snapshotKey);
  }
  if (title !== undefined) {
    paintHeading(root, title, description);
    reserveTime(root, summary?.editedAt);
  }
  root.removeAttribute('data-snapshot-pending');
  watchAccess(
    root,
    () => admit(notebookId),
    () => {
      root.style.visibility = 'hidden';
      root.querySelector('[data-save-reserved]')?.removeAttribute('data-save-reserved');
      for (const element of root.querySelectorAll(
        '[data-pending-cells], [data-pending-title], [data-pending-summary]'
      )) {
        element.replaceChildren();
      }
    }
  );

  /** @sideEffect Paints the known text without interpreting notebook metadata as HTML. */
  function paintHeading(element: HTMLElement, heading: string, description: string | undefined): void {
    const shownTitle = heading.trim() === '' ? placeholders.title : heading;
    for (const titleElement of element.querySelectorAll('[data-pending-title]')) {
      titleElement.textContent = shownTitle;
      titleElement.closest('button, h1')?.removeAttribute('aria-label');
      titleElement.closest('h1')?.toggleAttribute('data-placeholder', heading.trim() === '');
    }
    const summaryElement = element.querySelector('[data-pending-summary]');
    const shownSummary = description === '' ? placeholders.summary : description;
    summaryElement?.replaceChildren(document.createTextNode(shownSummary ?? ''));
  }

  /** @sideEffect Reads the optional public summary cache. */
  function readListedSummary(): KeptSummary | undefined {
    if (storageKey === undefined) {
      return undefined;
    }
    try {
      const cached: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      let entries = cached;
      if (ownerKey !== undefined) {
        if (!checkCache(cached, ownerKey)) {
          return undefined;
        }
        entries = cached.entries;
      }
      return findSummary(entries, notebookId);
    } catch {
      return undefined;
    }
  }
}

function findKeptSummary(entries: unknown, notebookId: string): KeptSummary | undefined {
  if (!Array.isArray(entries)) {
    return undefined;
  }
  const entry: unknown = entries.find(
    (value: unknown) =>
      typeof value === 'object' && value !== null && 'id' in value && value.id === notebookId
  );
  if (typeof entry !== 'object' || entry === null || !('title' in entry) || typeof entry.title !== 'string') {
    return undefined;
  }
  return {title: entry.title, editedAt: readEditedAt(entry)};

  function readEditedAt(value: object): number | undefined {
    if ('editedAt' in value && typeof value.editedAt === 'number' && Number.isFinite(value.editedAt)) {
      return value.editedAt;
    }
    return undefined;
  }
}

function readPendingPresentation(
  store: NotebookStore,
  notebookId: string,
  key: string | undefined,
  {isHydrated}: {readonly isHydrated: boolean}
): {heading: DraftHeading | undefined; cells: string} {
  if (!isHydrated || store.readCanPaintSnapshot?.(notebookId) === false) {
    return {heading: undefined, cells: ''};
  }
  return {heading: readDraftHeading(key), cells: readDraftCells(key)};
}

function computePendingHeading(
  notebook: {readonly title: string; readonly summary: string} | undefined,
  snapshot: DraftHeading | undefined,
  summary: KeptSummary | undefined
) {
  return {
    title: notebook?.title ?? snapshot?.title ?? summary?.title,
    description: notebook?.summary ?? snapshot?.summary
  };
}
