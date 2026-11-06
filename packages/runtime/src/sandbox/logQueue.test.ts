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
      queue.add('loop', 'log', `line ${index}`)
    ).filter(Boolean).length;
    queue.add('other', 'warn', 'one');
    queue.flush();

    expect(scheduled).toHaveLength(1);
    expect(mirrored).toBe(200);
    expect(posted.map(batch => batch.name)).toEqual(['loop', 'other']);
    expect(posted[0]?.entries.at(-1)?.text).toBe('line 99999');
    expect(posted[0]?.entries).toHaveLength(MAX_LOG_ENTRIES);
    expect(posted[0]?.omitted).toBe(100_000 - MAX_LOG_ENTRIES);
    expect(posted[1]).toEqual({name: 'other', entries: [{level: 'warn', text: 'one'}], omitted: 0});
    queue.flush();
    expect(posted).toHaveLength(2);
  });

  test('counts the entries a Worker left out with the batch it sends', () => {
    const {posted, queue, scheduled} = startQueue();

    queue.omit('printer', 0);
    expect(scheduled).toHaveLength(0);
    queue.omit('printer', 7);
    queue.add('printer', 'log', 'newest');
    queue.flush();

    expect(posted).toEqual([{name: 'printer', entries: [{level: 'log', text: 'newest'}], omitted: 7}]);
  });

  test("sends one cell's batch when named, and leaves the others to gather", () => {
    const {posted, queue} = startQueue();
    queue.add('animated', 'log', 'frame');
    queue.add('other', 'log', 'quiet');

    queue.flush('animated');

    expect(posted.map(batch => batch.name)).toEqual(['animated']);
  });

  test('keeps a batch of long entries within what the host reads', () => {
    const {posted, queue} = startQueue();

    for (let index = 0; index < MAX_LOG_ENTRIES; index += 1) {
      queue.add('loud', 'log', 'x'.repeat(MAX_LOG_ENTRY_LENGTH * 2));
    }
    queue.flush();

    const [batch] = posted;
    expect(batch?.omitted).toBeGreaterThan(0);
    expect((batch?.entries.length ?? 0) + (batch?.omitted ?? 0)).toBe(MAX_LOG_ENTRIES);
    expect(
      v.is(runtimeMessageSchema, {
        channel: RUNTIME_CHANNEL,
        type: 'cell-log',
        ...batch,
        entries: [...(batch?.entries ?? [])]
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
    (name, entries, omitted) => posted.push({name, entries, omitted}),
    flush => scheduled.push(flush)
  );
  return {posted, queue, scheduled};
}
