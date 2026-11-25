import {
  Button,
  chevronDownGlyph,
  Icon,
  packageGlyph,
  playGlyph,
  Skeleton,
  useIsHydrated
} from '@typerionlabs/ui';
import {useId} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {draftTitle} from '#/draftTitle.styles.ts';
import {
  computeDraftHeadingKey,
  computeDraftHeadingReaderScript,
  readDraftHeading
} from '#/lib/draftHeading.ts';
import type {DraftHeading} from '#/lib/draftHeading.ts';
import {isOwnedNotebookListCache} from '#/lib/notebookList.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {pageHeading} from '#/PageHeading.tsx';
import {computeSaveTimePainterScript, SaveStatus} from '#/SaveStatus.tsx';
import type {PageAction} from '#/types/chrome.ts';
import type {NotebookStore} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type KeptSummary = {readonly title: string; readonly editedAt: number | undefined};

/*
 * Constants.
 */

const SAVE_TIME_PAINTER = computeSaveTimePainterScript();
const HEADING_READER = computeDraftHeadingReaderScript();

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

/*
 * Components.
 */

/** Keeps known notebook chrome in place while its text and prose renderer arrive. */
export function DraftPending({
  notebookId,
  store,
  notebook
}: {
  notebookId: string;
  store: NotebookStore;
  notebook?: {readonly title: string; readonly summary: string};
}) {
  const {host} = useApp();
  const isHydrated = useIsHydrated();
  const pendingId = useId();
  const pathname = host.usePathname();
  const group = host.notebookGroups?.find(
    entry => entry.store === store && entry.edit(notebookId) === pathname
  );
  const snapshotKey = computeDraftHeadingKey(host, store, notebookId, pathname);
  const snapshot = isHydrated ? readDraftHeading(snapshotKey) : undefined;
  const summary =
    group?.initialNotebooks?.find(entry => entry.id === notebookId) ??
    (isHydrated ? store.readKeptList().find(entry => entry.id === notebookId) : undefined);
  const title = notebook?.title ?? snapshot?.title ?? summary?.title;
  const description = notebook?.summary ?? snapshot?.summary;
  const pendingLabel = title === undefined ? 'Opening notebook' : undefined;
  const markup = {__html: computeTitleMarkup(title)};
  const summaryMarkup = {__html: escapePendingMarkup(description ?? '')};
  const Script = host.Script;
  const config = JSON.stringify({
    pendingId,
    notebookId,
    storageKey: store.keptListStorageKey,
    ownerKey: group?.ownerKey,
    snapshotKey
  })
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return (
    <div id={pendingId} className={contents}>
      <PageFrame
        title={title ?? 'Notebook'}
        titleMenu={
          <span className={draftTitle.slot} data-draft-title>
            <Button
              variant="quiet"
              labelOverflow="truncates"
              className={draftTitle.button}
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
            saveState={{kind: 'saving'}}
            confirmedAt={summary?.editedAt}
            isPending
          />
        }
        modes={{mode: 'edit', onModeChange: refusePendingAction, isDisabled: true}}
        actions={PENDING_ACTIONS}
        heading={
          <header className={pageHeading.column}>
            <h1 className={pageHeading.title} aria-label={pendingLabel} suppressHydrationWarning>
              <span
                className={pageHeading.line}
                data-pending-title
                dangerouslySetInnerHTML={markup}
                suppressHydrationWarning
              />
            </h1>
            <p className={pageHeading.lede}>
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
          <Skeleton shape="block" height="file.lines" />
          <Skeleton shape="block" height="file.lines" />
          <Skeleton shape="block" height="file.lines" />
        </div>
      </PageFrame>
      {!isHydrated && notebook === undefined && store.keptListStorageKey !== undefined && (
        <Script>{`(${paintKeptTitle.toString()})(${config}, ${isOwnedNotebookListCache.toString()}, ${findKeptSummary.toString()}, ${HEADING_READER}, ${SAVE_TIME_PAINTER});`}</Script>
      )}
    </div>
  );
}

/*
 * Styles.
 */

const contents = css({display: 'contents'});
const pendingCells = css({display: 'flex', flexDirection: 'column', gap: 'notebook'});

/*
 * Helpers.
 */

function computeTitleMarkup(title: string | undefined): string {
  if (title === undefined) {
    return '';
  }
  const shown = title.trim() === '' ? 'Untitled' : title;
  return escapePendingMarkup(shown);
}

function escapePendingMarkup(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function refusePendingAction(): never {
  throw new Error('The notebook is still opening.');
}

/** @sideEffect Paints known heading metadata before hydration, without claiming the notebook is open. */
function paintKeptTitle(
  {
    pendingId,
    notebookId,
    storageKey,
    ownerKey,
    snapshotKey
  }: {
    readonly pendingId: string;
    readonly notebookId: string;
    readonly storageKey: string;
    readonly ownerKey?: string;
    readonly snapshotKey?: string;
  },
  checkCache: typeof isOwnedNotebookListCache,
  findSummary: typeof findKeptSummary,
  readHeading: (key: string | undefined) => DraftHeading | undefined,
  paintTime: (root: HTMLElement | null, editedAt: number | undefined) => void
): void {
  const snapshot = readHeading(snapshotKey);
  const summary = readListedSummary();
  const title = snapshot?.title ?? summary?.title;
  const root = document.getElementById(pendingId);
  if (title === undefined || root === null) {
    return;
  }
  paintHeading(root, title, snapshot?.summary);
  paintTime(root, summary?.editedAt);

  /** @sideEffect Paints the known text without interpreting notebook metadata as HTML. */
  function paintHeading(element: HTMLElement, heading: string, description: string | undefined): void {
    const shownTitle = heading.trim() === '' ? 'Untitled' : heading;
    for (const titleElement of element.querySelectorAll('[data-pending-title]')) {
      titleElement.textContent = shownTitle;
      titleElement.closest('button, h1')?.removeAttribute('aria-label');
    }
    element
      .querySelector('[data-pending-summary]')
      ?.replaceChildren(document.createTextNode(description ?? ''));
  }

  /** @sideEffect Reads the optional public summary cache. */
  function readListedSummary(): KeptSummary | undefined {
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
