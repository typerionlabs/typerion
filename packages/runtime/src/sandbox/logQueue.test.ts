import * as v from 'valibot';
import {describe, expect, test} from 'vite-plus/test';

import {createLogQueue, truncateEntry} from '#/sandbox/logQueue.ts';
import {
  MAX_LOG_ENTRIES,
  MAX_LOG_ENTRY_LENGTH,
  RUNTIME_CHANNEL,
  runtimeMessageSchema
} from '#/schemas/messages.ts';
import type {LogLevel} from '#/schemas/messages.ts';

/*
 * Types.
 */

type Posted = {
  readonly name: string;
  readonly generation: number;
  readonly entries: readonly {readonly level: LogLevel; readonly text: string}[];
  readonly omitted: number;
};

/*
 * Tests.
 */

describe('createLogQueue', () => {
  test('sends a flood as one batch of its newest entries, counting the rest, and mirrors only its start', () => {
    const {posted, queue, scheduled} = startQueue();

    const mirrored = Array.from({length: 100_000}, (_, index) =>
      queue.add('loop', 1, 'log', `line ${index}`)
    ).filter(Boolean).length;
    queue.add('other', 1, 'warn', 'one');
    queue.flush();

    expect(scheduled).toHaveLength(1);
    expect(mirrored).toBe(200);
    expect(posted.map(batch => batch.name)).toEqual(['loop', 'other']);
    expect(posted[0]?.entries.at(-1)?.text).toBe('line 99999');
    expect(posted[0]?.entries).toHaveLength(MAX_LOG_ENTRIES);
    expect(posted[0]?.omitted).toBe(100_000 - MAX_LOG_ENTRIES);
    expect(posted[1]).toEqual({
      name: 'other',
      generation: 1,
      entries: [{level: 'warn', text: 'one'}],
      omitted: 0
    });
    queue.flush();
    expect(posted).toHaveLength(2);
  });

  test('counts the entries a Worker left out with the batch it sends', () => {
    const {posted, queue, scheduled} = startQueue();

    queue.omit('printer', 1, 0);
    expect(scheduled).toHaveLength(0);
    queue.omit('printer', 1, 7);
    queue.add('printer', 1, 'log', 'newest');
    queue.flush();

    expect(posted).toEqual([
      {name: 'printer', generation: 1, entries: [{level: 'log', text: 'newest'}], omitted: 7}
    ]);
  });

  test("sends one cell's batch when named, and leaves the others to gather", () => {
    const {posted, queue} = startQueue();
    queue.add('animated', 1, 'log', 'frame');
    queue.add('other', 1, 'log', 'quiet');

    queue.flush('animated');

    expect(posted.map(batch => batch.name)).toEqual(['animated']);
  });

  test('forgets a dropped batch before its scheduled flush without losing other cells', () => {
    const {posted, queue, scheduled} = startQueue();
    queue.add('gone', 1, 'log', 'old');
    queue.add('kept', 1, 'log', 'still here');

    queue.drop('gone');
    scheduled[0]?.();

    expect(posted).toEqual([
      {name: 'kept', generation: 1, entries: [{level: 'log', text: 'still here'}], omitted: 0}
    ]);
    queue.add('gone', 2, 'log', 'fresh');
    queue.flush('gone');
    expect(posted.at(-1)).toEqual({
      name: 'gone',
      generation: 2,
      entries: [{level: 'log', text: 'fresh'}],
      omitted: 0
    });
  });

  test('keeps generations separate when another incarnation starts before a queued batch flushes', () => {
    const {posted, queue} = startQueue();
    queue.add('reused', 1, 'log', 'old packet');
    queue.add('reused', 2, 'log', 'new packet');

    queue.flush();

    expect(posted).toEqual([
      {name: 'reused', generation: 1, entries: [{level: 'log', text: 'old packet'}], omitted: 0},
      {name: 'reused', generation: 2, entries: [{level: 'log', text: 'new packet'}], omitted: 0}
    ]);
  });

  test('keeps a batch of long entries within what the host reads', () => {
    const {posted, queue} = startQueue();

    for (let index = 0; index < MAX_LOG_ENTRIES; index += 1) {
      queue.add('loud', 1, 'log', 'x'.repeat(MAX_LOG_ENTRY_LENGTH * 2));
    }
    queue.flush();

    const [batch] = posted;
    if (batch === undefined) {
      throw new Error('The queue discarded every entry instead of reporting its bounded batch.');
    }
    expect(batch.omitted).toBeGreaterThan(0);
    expect(batch.entries.length + batch.omitted).toBe(MAX_LOG_ENTRIES);
    expect(
      v.is(runtimeMessageSchema, {
        channel: RUNTIME_CHANNEL,
        type: 'cell-log',
        name: batch.name,
        omitted: batch.omitted,
        entries: batch.entries
      })
    ).toBe(true);
  });
});

describe('truncateEntry', () => {
  test('cuts an entry too long to read, saying how much more there was', () => {
    const lines = Array.from({length: 100_000}, (_, index) => `line ${index}`).join('\n');
    const cut = truncateEntry(lines);

    expect(cut.split('\n')).toHaveLength(201);
    expect(cut.endsWith('\n… 99,800 more lines')).toBe(true);
    expect(truncateEntry('x'.repeat(30_000)).endsWith('… 20,100 more characters')).toBe(true);
    expect(truncateEntry('x'.repeat(30_000)).length).toBeLessThanOrEqual(MAX_LOG_ENTRY_LENGTH);
    expect(truncateEntry('short')).toBe('short');
  });

  test('cuts a few very long lines by their characters', () => {
    const cut = truncateEntry(Array.from({length: 300}, () => 'y'.repeat(1000)).join('\n'));

    expect(cut.length).toBeLessThanOrEqual(MAX_LOG_ENTRY_LENGTH);
    expect(cut).toMatch(/more characters$/);
  });
});

/*
 * Helpers.
 */

function startQueue(): {
  readonly posted: Posted[];
  readonly queue: ReturnType<typeof createLogQueue>;
  readonly scheduled: (() => void)[];
} {
  const posted: Posted[] = [];
  const scheduled: (() => void)[] = [];
  const queue = createLogQueue(
    (name, generation, entries, omitted) => posted.push({name, generation, entries, omitted}),
    flush => scheduled.push(flush)
  );
  return {posted, queue, scheduled};
}
