/*
 * A cell's log on its way to the host, in batches, so a loop that logs a hundred thousand lines
 * doesn't meet the host's cap on messages a second.
 */

import {MAX_LOG_BATCH_LENGTH, MAX_LOG_ENTRIES, MAX_LOG_ENTRY_LENGTH} from '#/schemas/messages.ts';
import type {LogLevel} from '#/schemas/messages.ts';

/*
 * Types.
 */

export type LogEntry = {readonly level: LogLevel; readonly text: string};

export type LogQueue = {
  /** Queues an entry. True while the browser's console should get it too, which a flood stops. */
  readonly add: (name: string, generation: number, level: LogLevel, text: string) => boolean;
  /** Counts entries left out before they reached the queue, so the batch still says how many there were. */
  readonly omit: (name: string, generation: number, count: number) => void;
  /** Sends one cell's batch now, or every cell's when no cell is named. */
  readonly flush: (name?: string) => void;
  readonly drop: (name: string) => void;
};

type Batch = {readonly generation: number; entries: LogEntry[]; omitted: number; added: number};

/*
 * Constants.
 */

/** Keeps a notebook of many logging cells far below the host's cap on messages. */
const FLUSH_DELAY_MS = 50;

const MAX_ENTRY_LINES = 200;

/** Room left in a cut entry for its note of how much more there was. */
const CUT_NOTE_ROOM = 100;

/** Entries a batch also writes to the browser's console, so a flood can't stall it either. */
const MAX_MIRRORED_ENTRIES = 200;

/**
 * `schedule` runs the flush later, which a test replaces.
 * @sideEffect The returned queue schedules timers and posts batches.
 */
export function createLogQueue(
  post: (name: string, generation: number, entries: readonly LogEntry[], omitted: number) => void,
  schedule: (flush: () => void) => void = flush => setTimeout(flush, FLUSH_DELAY_MS)
): LogQueue {
  const batches = new Map<string, Batch>();
  const timer = {isScheduled: false};

  const send = (name: string, batch: Batch): void => {
    batches.delete(name);
    const kept = keepWithinBudget(batch.entries);
    post(name, batch.generation, kept, batch.omitted + batch.entries.length - kept.length);
  };
  const flushAll = (): void => {
    timer.isScheduled = false;
    for (const [name, batch] of batches) {
      send(name, batch);
    }
  };

  const readBatch = (name: string, generation: number): Batch => {
    const known = batches.get(name);
    if (known?.generation === generation) {
      return known;
    }
    if (known !== undefined) {
      send(name, known);
    }
    const batch = {generation, entries: [], omitted: 0, added: 0};
    batches.set(name, batch);
    return batch;
  };
  const scheduleFlush = (): void => {
    if (!timer.isScheduled) {
      timer.isScheduled = true;
      schedule(flushAll);
    }
  };

  return {
    add: (name, generation, level, text) => {
      const batch = readBatch(name, generation);
      batch.entries.push({level, text: truncateEntry(text)});
      // In chunks, so a flood costs a copy now and then rather than one for every line.
      if (batch.entries.length > MAX_LOG_ENTRIES * 2) {
        const dropped = batch.entries.length - MAX_LOG_ENTRIES;
        batch.entries.splice(0, dropped);
        batch.omitted += dropped;
      }
      batch.added += 1;
      scheduleFlush();
      return batch.added <= MAX_MIRRORED_ENTRIES;
    },
    omit: (name, generation, count) => {
      if (count === 0) {
        return;
      }
      readBatch(name, generation).omitted += count;
      scheduleFlush();
    },
    drop: name => {
      batches.delete(name);
    },
    flush: name => {
      if (name === undefined) {
        flushAll();
        return;
      }
      const batch = batches.get(name);
      if (batch !== undefined) {
        send(name, batch);
      }
    }
  };
}

/*
 * Helpers.
 */

export function truncateEntry(text: string): string {
  if (text.length <= MAX_LOG_ENTRY_LENGTH && !text.includes('\n')) {
    return text;
  }
  const keptLength = MAX_LOG_ENTRY_LENGTH - CUT_NOTE_ROOM;
  const lineEnd = findLineEnd(text, MAX_ENTRY_LINES);
  if (lineEnd !== undefined && lineEnd <= keptLength) {
    const more = countLines(text.slice(lineEnd + 1));
    return `${text.slice(0, lineEnd)}\n… ${formatCount(more)} more ${more === 1 ? 'line' : 'lines'}`;
  }
  if (text.length <= MAX_LOG_ENTRY_LENGTH) {
    return text;
  }
  return `${text.slice(0, keptLength)}… ${formatCount(text.length - keptLength)} more characters`;
}

function keepWithinBudget(entries: readonly LogEntry[]): readonly LogEntry[] {
  const newest = entries.slice(-MAX_LOG_ENTRIES);
  const lengths = newest.map(entry => entry.text.length);
  const total = {length: lengths.reduce((sum, length) => sum + length, 0), start: 0};
  while (total.length > MAX_LOG_BATCH_LENGTH) {
    total.length -= lengths[total.start] ?? 0;
    total.start += 1;
  }
  return newest.slice(total.start);
}

function findLineEnd(text: string, count: number): number | undefined {
  const found = {index: -1};
  for (let line = 0; line < count; line += 1) {
    found.index = text.indexOf('\n', found.index + 1);
    if (found.index === -1) {
      return undefined;
    }
  }
  return found.index;
}

function countLines(text: string): number {
  const found = {index: text.indexOf('\n'), count: 1};
  while (found.index !== -1) {
    found.count += 1;
    found.index = text.indexOf('\n', found.index + 1);
  }
  return found.count;
}

function formatCount(count: number): string {
  return new Intl.NumberFormat().format(count);
}
