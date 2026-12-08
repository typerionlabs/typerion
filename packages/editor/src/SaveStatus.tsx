import {useQueryClient} from '@tanstack/react-query';
import {announce, InfoTip, InlineSeparator} from '@typerionlabs/ui';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';

import type {SaveState} from '#/draftSaver.ts';
import {NOTEBOOKS_QUERY_KEY} from '#/lib/notebookList.ts';
import type {NotebookStore, NotebookSummary} from '#/types/host.ts';
import {css, cva, cx} from '#styled-system/css/index.js';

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

/** The settled state whose words a reserved line measures: the same stacked words as saving. */
const RESERVED_STATE: Exclude<SaveState, {kind: 'failed'}> = {kind: 'saved'};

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
  confirmedAt
}: {
  saveState: SaveState | undefined;
  notebookId: string;
  store: NotebookStore;
  /** When this page's last save landed, newer than a list's row until the list hears of it. */
  confirmedAt: number | undefined;
}) {
  const editedAt = computeNewer(useListedEditedAt(store, notebookId), confirmedAt);
  const now = useMinuteClock();
  if (saveState === undefined) {
    return <ReservedLine editedAt={editedAt} now={now} />;
  }

  if (saveState.kind === 'failed') {
    const sentence = computeFailureSentence(saveState);
    return (
      <span className={status({tone: 'failure'})} data-save-state="failed">
        <span className={wordsRoom}>
          <span className={failureWhole}>{sentence}</span>
          <span className={failureShort}>
            <span className={failureWord}>{FAILURE_SHORT}</span>
            <InfoTip label={TIP_LABEL} tip={sentence} size="sm" />
          </span>
        </span>
        <span className={wordsMeasure} aria-hidden data-word={sentence} />
      </span>
    );
  }
  if (editedAt === undefined) {
    return null;
  }
  const time = computeEditedLine(editedAt, now);
  return (
    <span className={status({tone: 'quiet'})} data-save-state={saveState.kind}>
      <span className={wordsRoom}>
        <span className={shownWords}>
          <SettledLabel saveState={saveState} content="shown" />
          <InlineSeparator />
          <span data-save-time="shown">{time}</span>
        </span>
      </span>
      <span className={wordsMeasure} aria-hidden inert>
        <SettledLabel saveState={saveState} content="measure" />
        <InlineSeparator />
        <span className={wordsMeasure} data-word={time} />
      </span>
    </span>
  );
}

/**
 * The room a settled line with a known edited time takes, unseen, while its save state is unchecked, so the
 * line paints in place and the title beside it never resizes. An unknown time reserves nothing, unless a
 * pre-hydration painter marks it known.
 */
function ReservedLine({editedAt, now}: {editedAt: number | undefined; now: number}) {
  return (
    <span
      className={cx(status({tone: 'quiet'}), reservedLine)}
      data-save-line="reserved"
      data-save-reserved={editedAt === undefined ? undefined : ''}
      aria-hidden
      inert
      suppressHydrationWarning
    >
      <span className={wordsRoom} />
      <span className={wordsMeasure}>
        <SettledLabel saveState={RESERVED_STATE} content="measure" />
        <InlineSeparator />
        <span
          className={wordsMeasure}
          data-save-time="reserved"
          data-word={editedAt === undefined ? '' : computeEditedLine(editedAt, now)}
          suppressHydrationWarning
        />
      </span>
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
    <span className={withTip} data-save-label={content === 'shown' ? '' : undefined}>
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
        <InfoTip label={TIP_LABEL} tip={saveState.problem ?? CONFLICT_SENTENCE} size="sm" />
      )}
    </span>
  );
}

/*
 * Styles.
 */

const status = cva({
  // Failure sentences yield only after the title reaches its minimum.
  base: {
    display: 'flex',
    alignItems: 'center',
    flex: '0 1 auto',
    minWidth: 'none',
    fontSize: 'status',
    color: 'text.muted',
    whiteSpace: 'nowrap',
    anchorName: '--save-status-start'
  },
  variants: {
    tone: {
      quiet: {flex: 'none', '@pageName/pageStatusDown': {display: 'none'}},
      failure: {color: 'danger'}
    }
  }
});

const reservedLine = css({visibility: 'hidden', '&:not([data-save-reserved])': {display: 'none'}});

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

/** The room past the whole status line, which gives way only after the title reaches its minimum. */
const wordsRoom = css({
  flexShrink: '1',
  width: 'saveStatusSlack',
  minWidth: 'none',
  containerName: 'saveStatusRoom',
  containerType: 'inline-size'
});

const shownWords = css({
  display: 'inline-flex',
  alignItems: 'center',
  '@saveStatusRoom/saveStatusFitsDown': {display: 'none'}
});

/** A status's words, unseen, which it asks room for. */
const wordsMeasure = css({
  display: 'inline-flex',
  alignItems: 'center',
  flex: 'none',
  visibility: 'hidden',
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

/** A script that reserves a known edited time's line before hydration, in the live formatter's words. */
export function computeReservedTimePainterScript(): string {
  const units = JSON.stringify(EDITED_UNITS, (_key, value: unknown) =>
    value === Infinity ? Number.MAX_VALUE : value
  );
  return `(${createReservedTimePainter.toString()})(${computeEditedLine.toString()}, ${units})`;
}

/** The later of two times, either of which may be unknown. */
function computeNewer(first: number | undefined, second: number | undefined): number | undefined {
  if (first === undefined || second === undefined) {
    return first ?? second;
  }
  return Math.max(first, second);
}

function createReservedTimePainter(computeLine: typeof computeEditedLine, units: readonly EditedUnit[]) {
  const format = new Intl.RelativeTimeFormat(undefined, {numeric: 'auto'});
  /** @sideEffect Reserves the line of a known edited time before hydration. */
  return (root: HTMLElement, editedAt: number | undefined): void => {
    const time = root.querySelector<HTMLElement>('[data-save-line] [data-save-time="reserved"]');
    if (time === null || editedAt === undefined) {
      return;
    }
    time.dataset.word = computeLine(editedAt, Date.now(), units, format);
    time.closest('[data-save-line]')?.setAttribute('data-save-reserved', '');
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
