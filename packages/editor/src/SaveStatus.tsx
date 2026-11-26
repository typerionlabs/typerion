import {useQueryClient} from '@tanstack/react-query';
import {announce, IconButton, infoFilledGlyph, infoGlyph} from '@typerionlabs/ui';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';

import {BrowserStorageNotice} from '#/BrowserStorageNotice.tsx';
import type {SaveState} from '#/draftSaver.ts';
import {NOTEBOOKS_QUERY_KEY} from '#/lib/notebookList.ts';
import type {NotebookStore, NotebookSummary} from '#/types/host.ts';
import {css, cva} from '#styled-system/css/index.js';

/*
 * Types.
 */

type SettledKind = Exclude<SaveState['kind'], 'failed'>;

type EditedUnit = {readonly unit: Intl.RelativeTimeFormatUnit; readonly ms: number; readonly limit: number};

/*
 * Constants.
 */

/** Every settled word, each in the same place, so the box is as wide as the widest and nothing moves. */
const SETTLED_LABELS: Readonly<Record<SettledKind, string>> = {
  saving: 'Saving…',
  saved: 'Saved',
  conflict: 'Not saved'
};

/**
 * The words that share a row with the edited time, so the box keeps the widest of them and the time
 * never moves between them. A conflict's "Not saved" is drawn only when it's the state.
 */
const RESERVED_KINDS: readonly SettledKind[] = ['saving', 'saved'];

/** A failure's short form, for a narrow bar, whose tip holds the whole sentence. */
const FAILURE_SHORT = 'Not saved';

const TIP_LABEL = 'Why it’s not saved';

const EDITS_KEPT = 'Your edits are still on this page. Download keeps a copy.';

const EDITS_KEPT_AND_RETRYING =
  'Your edits are still on this page, and Typerion tries again shortly. Download keeps a copy.';

const CONFLICT_SENTENCE = 'This notebook was changed somewhere else since you opened it.';

const MINUTE_MS = 60_000;

const DAY_MS = 24 * 60 * MINUTE_MS;

/** An edit's age in whole years, once it's past every finer unit. */
const YEARS: EditedUnit = {unit: 'year', ms: 365 * DAY_MS, limit: Infinity};

/** The unit an edit's age is told in: the first whose `limit` of it the age is under. */
const EDITED_UNITS: readonly EditedUnit[] = [
  {unit: 'minute', ms: MINUTE_MS, limit: 60},
  {unit: 'hour', ms: 60 * MINUTE_MS, limit: 24},
  {unit: 'day', ms: DAY_MS, limit: 7},
  {unit: 'week', ms: 7 * DAY_MS, limit: 5},
  {unit: 'month', ms: 30 * DAY_MS, limit: 12},
  YEARS
];

const EDITED_FORMAT = new Intl.RelativeTimeFormat(undefined, {numeric: 'auto'});

/*
 * Components.
 */

/**
 * Whether the draft's edits are kept, and when it was edited, as quiet text beside its title, which a
 * narrow bar folds away. A failure never folds away. `useSaveAnnouncement` speaks it.
 */
export function SaveStatus({
  saveState,
  notebookId,
  store,
  confirmedAt,
  isPending = false
}: {
  saveState: SaveState;
  notebookId: string;
  store: NotebookStore;
  /** When this page's last save landed, newer than a list's row until the list hears of it. */
  confirmedAt: number | undefined;
  /** Reserves the save line without displaying a save claim while the notebook opens. */
  isPending?: boolean;
}) {
  const editedAt = computeNewer(useListedEditedAt(store, notebookId), confirmedAt);

  if (saveState.kind === 'failed') {
    const sentence = computeFailureSentence(saveState);
    return (
      <span className={status({tone: 'failure'})} data-save-state="failed">
        <span className={wordsRoom}>
          <span className={failureWhole}>{sentence}</span>
          <span className={failureShort}>
            <span className={failureWord}>{FAILURE_SHORT}</span>
            <IconButton
              glyph={infoGlyph}
              activeGlyph={infoFilledGlyph}
              label={TIP_LABEL}
              tip={sentence}
              variant="inline"
              size="sm"
            />
          </span>
        </span>
        <span className={wordsMeasure} aria-hidden data-word={sentence} />
      </span>
    );
  }
  return (
    <span
      className={status({tone: 'quiet'})}
      data-save-state={saveState.kind}
      data-save-pending={isPending ? '' : undefined}
      aria-hidden={isPending ? true : undefined}
      inert={isPending}
    >
      <span className={wordsRoom}>
        <span className={shownWords}>
          <SettledLabel saveState={saveState} content="shown" />
        </span>
      </span>
      <span className={wordsMeasure} aria-hidden inert>
        <SettledLabel saveState={saveState} content="measure" />
      </span>
      {(editedAt !== undefined || isPending) && <EditedTime editedAt={editedAt} isPending={isPending} />}
      {store.persistence === 'browser' && !isPending && <BrowserStorageNotice />}
    </span>
  );
}

/** A settled status's word, and a conflict's ⓘ, which holds why it's not saved. */
function SettledLabel({
  saveState,
  content
}: {
  saveState: Exclude<SaveState, {kind: 'failed'}>;
  content: 'shown' | 'measure';
}) {
  return (
    <span className={withTip}>
      <span className={labelStack}>
        {readStackedKinds(saveState.kind).map(kind => {
          const shown = kind === saveState.kind && content === 'shown' ? 'current' : 'reserved';
          return (
            <span
              key={kind}
              className={labelWord({shown})}
              aria-hidden={shown === 'reserved'}
              data-word={SETTLED_LABELS[kind]}
            >
              {shown === 'current' ? SETTLED_LABELS[kind] : undefined}
            </span>
          );
        })}
      </span>
      {saveState.kind === 'conflict' && (
        <IconButton
          glyph={infoGlyph}
          activeGlyph={infoFilledGlyph}
          label={TIP_LABEL}
          tip={saveState.problem ?? CONFLICT_SENTENCE}
          variant="inline"
          size="sm"
        />
      )}
    </span>
  );
}

/**
 * How long ago the notebook was edited, and its unseen width, which its room is measured against. It
 * alone re-renders as the minutes pass.
 */
function EditedTime({editedAt, isPending}: {editedAt: number | undefined; isPending: boolean}) {
  const now = useMinuteClock();
  const line = ` · ${computeEditedLine(editedAt ?? now, now)}`;
  return (
    <>
      <span className={timeRoom}>
        <span className={shownTime} data-save-time="shown" suppressHydrationWarning={isPending}>
          {line}
        </span>
      </span>
      <span
        className={timeMeasure}
        aria-hidden
        data-save-time="measure"
        data-word={line}
        suppressHydrationWarning={isPending}
      />
    </>
  );
}

/*
 * Styles.
 */

const status = cva({
  // As wide as its words, and it gives way only once the title has, since the title gives way by a far
  // greater weight down to its least width.
  base: {
    display: 'flex',
    alignItems: 'center',
    flex: '0 1 auto',
    minWidth: 'none',
    fontSize: 'status',
    color: 'text.muted',
    whiteSpace: 'nowrap',
    anchorName: '--save-status-start',
    '&[data-save-pending]': {visibility: 'hidden'}
  },
  variants: {tone: {quiet: {}, failure: {color: 'danger'}}}
});

const withTip = css({display: 'inline-flex', alignItems: 'center', gap: 'saveStatus'});

const labelStack = css({display: 'inline-grid'});

// Each word sits at the box's end, so the box's slack falls before it, by the title, and the word reads
// with the edited time after it.
const labelWord = cva({
  base: {gridArea: '1 / 1', justifySelf: 'end'},
  variants: {
    shown: {
      current: {anchorName: '--save-status-word'},
      reserved: {visibility: 'hidden', _before: {content: 'attr(data-word)'}}
    }
  }
});

/**
 * The room past a status's words: `saveStatusSlack` while they fit, and nothing once they don't. What it
 * shows overflows it from the status's start. It gives way only once the edited time has gone.
 */
const wordsRoom = css({
  flexShrink: '1',
  width: 'saveStatusSlack',
  minWidth: 'none',
  containerName: 'saveStatusRoom',
  containerType: 'inline-size'
});

const shownWords = css({display: 'inline-flex', '@saveStatusRoom/saveStatusFitsDown': {display: 'none'}});

/** A status's words, unseen, which it asks room for. */
const wordsMeasure = css({
  flex: 'none',
  visibility: 'hidden',
  _before: {content: 'attr(data-word)'}
});

/**
 * The room past the edited time, the first to give way by its weight, so the time goes before the
 * status's word does.
 */
const timeRoom = css({
  flexShrink: 1000000,
  width: 'saveStatusSlack',
  minWidth: 'none',
  containerName: 'saveStatusTimeRoom',
  containerType: 'inline-size'
});

// Kept as typed, since the space that opens the line would fall away at the start of its box.
const shownTime = css({
  whiteSpace: 'pre',
  '@saveStatusTimeRoom/saveStatusFitsDown': {display: 'none'}
});

/**
 * The edited time's width, unseen. Once its room has gone it gives way, by a weight between its room's
 * and the words' room's, so the words keep their room until it has.
 */
const timeMeasure = css({
  flexShrink: 1000,
  minWidth: 'none',
  overflow: 'hidden',
  visibility: 'hidden',
  whiteSpace: 'pre',
  _before: {content: 'attr(data-word)'}
});

const failureWhole = css({
  display: 'block',
  anchorName: '--save-status-word',
  width: 'contentMax',
  '@saveStatusRoom/saveStatusFitsDown': {display: 'none'}
});

const failureShort = css({
  display: 'none',
  alignItems: 'center',
  gap: 'saveStatus',
  '@saveStatusRoom/saveStatusFitsDown': {display: 'inline-flex'}
});

const failureWord = css({anchorName: '--save-status-word'});

/*
 * Hooks.
 */

/**
 * Speaks a failure's whole sentence once, whatever the bar shows of it. Only a failure is spoken, since
 * saving happens on every pause in typing and a conflict's own panel speaks for it. It belongs to what
 * stays mounted while the page's bar may be drawn again, so a new bar never says it twice.
 * @sideEffect Announces a failure once.
 */
export function useSaveAnnouncement(saveState: SaveState): void {
  const announcement = computeAnnouncement(saveState);
  const announced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (announcement === undefined) {
      announced.current = undefined;
      return;
    }
    if (announced.current === announcement) {
      return;
    }
    announced.current = announcement;
    announce(announcement);
  }, [announcement]);
}

/**
 * When the notebook was last edited, as the notebook list already loaded says, or `undefined` while no
 * list of `store`'s has its row. A list's query is the one whose function is `store.list`, so this
 * reads the list the sidebar fetched and never fetches one.
 * @sideEffect Subscribes to the query cache.
 */
function useListedEditedAt(store: NotebookStore, notebookId: string): number | undefined {
  const queryClient = useQueryClient();
  const readEditedAt = (): number | undefined => {
    const lists = queryClient.getQueriesData<readonly NotebookSummary[]>({
      queryKey: NOTEBOOKS_QUERY_KEY,
      predicate: query => query.options.queryFn === store.list
    });
    for (const [, rows] of lists) {
      const row = rows?.find(summary => summary.id === notebookId);
      if (row !== undefined) {
        return row.editedAt;
      }
    }
    return undefined;
  };
  return useSyncExternalStore(
    onChange => queryClient.getQueryCache().subscribe(onChange),
    readEditedAt,
    readEditedAt
  );
}

/**
 * The time, read again a minute after the last reading, so the edited time moves on while the page
 * shows. It stops while the page is hidden, and catches up when it shows again.
 * @sideEffect Ticks a timer while mounted and the page shows.
 */
function useMinuteClock(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const clock: {timer: ReturnType<typeof setInterval> | undefined} = {timer: undefined};
    const stop = (): void => {
      clearInterval(clock.timer);
      clock.timer = undefined;
    };
    const start = (): void => {
      stop();
      clock.timer = setInterval(() => setNow(Date.now()), MINUTE_MS);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        stop();
        return;
      }
      setNow(Date.now());
      start();
    };
    if (document.visibilityState === 'visible') {
      start();
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, []);
  return now;
}

/*
 * Helpers.
 */

/** The pending line uses the live formatter before hydration, including an older cached edit time. */
export function computeSaveTimePainterScript(): string {
  const units = JSON.stringify(EDITED_UNITS, (_key, value: unknown) =>
    value === Infinity ? Number.MAX_VALUE : value
  );
  return `(${createSaveTimePainter.toString()})(${computeEditedLine.toString()}, ${units})`;
}

/** The later of two times, either of which may be unknown. */
function computeNewer(first: number | undefined, second: number | undefined): number | undefined {
  if (first === undefined || second === undefined) {
    return first ?? second;
  }
  return Math.max(first, second);
}

function createSaveTimePainter(computeLine: typeof computeEditedLine, units: readonly EditedUnit[]) {
  const format = new Intl.RelativeTimeFormat(undefined, {numeric: 'auto'});
  /** @sideEffect Paints the pending save time before hydration. */
  return (root: HTMLElement | null, editedAt: number | undefined): void => {
    if (root === null || editedAt === undefined) {
      return;
    }
    const line = ` · ${computeLine(editedAt, Date.now(), units, format)}`;
    for (const element of root.querySelectorAll<HTMLElement>('[data-save-time]')) {
      if (element.dataset.saveTime === 'measure') {
        element.dataset.word = line;
      } else {
        element.textContent = line;
      }
    }
  };
}

/** The reserved words, and a conflict's when it's the state, stacked in one cell. */
function readStackedKinds(kind: SettledKind): readonly SettledKind[] {
  return RESERVED_KINDS.includes(kind) ? RESERVED_KINDS : [...RESERVED_KINDS, kind];
}

/** How long ago a notebook was edited, as of `now`, in the reader's language: "edited 3 hours ago". */
function computeEditedLine(
  editedAt: number,
  now: number,
  units: readonly EditedUnit[] = EDITED_UNITS,
  format: Intl.RelativeTimeFormat = EDITED_FORMAT
): string {
  const age = Math.max(0, now - editedAt);
  if (age < units[0]!.ms) {
    return 'edited just now';
  }
  const {unit, ms} = units.find(({ms, limit}) => age < ms * limit) ?? units[units.length - 1]!;
  return `edited ${format.format(-Math.floor(age / ms), unit)}`;
}

/** A failed save's whole sentence: the store's reason between what failed and that the edits are safe. */
function computeFailureSentence(failure: Extract<SaveState, {kind: 'failed'}>): string {
  const kept = failure.retry === 'later' ? EDITS_KEPT_AND_RETRYING : EDITS_KEPT;
  return `Couldn’t save. ${failure.message} ${kept}`;
}

function computeAnnouncement(saveState: SaveState): string | undefined {
  if (saveState.kind === 'failed') {
    return computeFailureSentence(saveState);
  }
  // A conflict's panel in the notebook is an alert of its own, so the bar says it once by staying quiet.
  return undefined;
}
