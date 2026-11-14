import {computeSha256} from '@typerionlabs/python/hash';
import {describe, expect, test, vi} from 'vite-plus/test';

import type {FileAnswer} from '#/createRuntimeHost.ts';
import {createDataFileServing} from '#/dataFileServing.ts';
import {MAX_DATA_FILE_BYTES} from '#/schemas/limits.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {HostMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

type Answer = Extract<HostMessage, {readonly type: 'data-file'}>['answer'];

/*
 * Constants.
 */

const STARS = new TextEncoder().encode('name\nVega\n');

/*
 * Tests.
 */

describe('createDataFileServing', () => {
  test("reads the SHA-256 the run's lock pins, and leaves the store's bytes whole for its next read", async () => {
    const bytes = STARS.slice();
    const sha256 = await computeSha256(bytes.slice(), 'hex');
    const readFile = vi.fn((_sha256: string): Promise<FileAnswer> => Promise.resolve({kind: 'file', bytes}));
    const {serve} = createServing(readFile);

    const answer = await serve({'data/stars.csv': sha256}, 'data/stars.csv');

    expect(readFile).toHaveBeenCalledWith(sha256);
    expect(answer.outcome === 'file' && new TextDecoder().decode(answer.bytes)).toBe('name\nVega\n');
    expect(bytes.byteLength).toBe(STARS.byteLength);
    const again = await serve({'data/stars.csv': sha256}, 'data/stars.csv');
    expect(again.outcome === 'file' && new TextDecoder().decode(again.bytes)).toBe('name\nVega\n');
  });

  test('reads and checks a file once for every request waiting on it, and answers each with its own copy', async () => {
    const sha256 = await computeSha256(STARS.slice(), 'hex');
    const release = {resolve: (_answer: FileAnswer): void => undefined};
    const stored = new Promise<FileAnswer>(resolve => {
      release.resolve = resolve;
    });
    const readFile = vi.fn((_sha256: string): Promise<FileAnswer> => stored);
    const {serving, sent} = createServing(readFile);
    serving.track(0, {'data/stars.csv': sha256});
    const requests = Array.from({length: 3}, (_, requestId) =>
      serving.serve({
        channel: RUNTIME_CHANNEL,
        type: 'read-data-file',
        requestId,
        runId: 0,
        path: 'data/stars.csv'
      })
    );
    release.resolve({kind: 'file', bytes: STARS.slice()});
    await Promise.all(requests);

    expect(readFile).toHaveBeenCalledTimes(1);
    expect(sent.map(message => message.answer.outcome === 'file' && message.answer.bytes.byteLength)).toEqual(
      [STARS.byteLength, STARS.byteLength, STARS.byteLength]
    );
  });

  test('refuses bytes that miss the pin, a file past the ceiling, and a path the lock does not list', async () => {
    const pin = await computeSha256(STARS.slice(), 'hex');
    const readFile = vi.fn((sha256: string): Promise<FileAnswer> =>
      Promise.resolve({
        kind: 'file',
        bytes: sha256 === pin ? new Uint8Array(MAX_DATA_FILE_BYTES + 1) : STARS.slice()
      })
    );
    const {serve} = createServing(readFile);

    const answers = [
      await serve({'data/stars.csv': 'f'.repeat(64)}, 'data/stars.csv'),
      await serve({'data/stars.csv': pin}, 'data/stars.csv'),
      await serve({'data/stars.csv': pin}, 'data/planets.csv')
    ];

    expect(answers).toEqual([{outcome: 'mismatch'}, {outcome: 'too-large'}, {outcome: 'unlisted'}]);
    expect(readFile).toHaveBeenCalledTimes(2);
  });

  test("passes a store's moved and refused answers on, and answers an unlisted path without asking it", async () => {
    const answers: readonly FileAnswer[] = [
      {kind: 'moved', current: '7'},
      {kind: 'refused', message: 'This browser holds no notebook files yet.'}
    ];
    const lock = {'data/stars.csv': 'a'.repeat(64)};
    const passed = await Promise.all(
      answers.map(stored => createServing(() => Promise.resolve(stored)).serve(lock, 'data/stars.csv'))
    );
    const readFile = vi.fn((_sha256: string): Promise<FileAnswer> =>
      Promise.resolve({kind: 'moved', current: '7'})
    );

    expect(passed).toEqual([
      {outcome: 'moved'},
      {outcome: 'refused', message: 'This browser holds no notebook files yet.'}
    ]);
    expect(await createServing(readFile).serve(lock, 'data/planets.csv')).toEqual({outcome: 'unlisted'});
    expect(readFile).not.toHaveBeenCalled();
  });

  test('releases only locks without a remaining body or kept owner', async () => {
    const lock = {'data/stars.csv': 'a'.repeat(64)};
    const {serving, sent} = createServing(() =>
      Promise.resolve({kind: 'refused', message: 'This browser holds no notebook files yet.'})
    );
    serving.track(0, lock);
    serving.track(1, lock);
    serving.retain(runId => runId === 1);

    await serving.serve({
      channel: RUNTIME_CHANNEL,
      type: 'read-data-file',
      requestId: 0,
      runId: 0,
      path: 'data/stars.csv'
    });
    await serving.serve({
      channel: RUNTIME_CHANNEL,
      type: 'read-data-file',
      requestId: 1,
      runId: 1,
      path: 'data/stars.csv'
    });

    expect(sent.map(message => message.answer.outcome)).toEqual(['unlisted', 'refused']);
  });
});

/*
 * Helpers.
 */

/** A serving whose answers are moved through `structuredClone` as `postMessage` would move them. */
function createServing(readFile: (sha256: string) => Promise<FileAnswer>) {
  const sent: Extract<HostMessage, {readonly type: 'data-file'}>[] = [];
  const serving = createDataFileServing(readFile, (message, transfer) => {
    sent.push(structuredClone(message, {transfer: [...transfer]}));
  });
  const serve = async (files: Readonly<Record<string, string>>, path: string): Promise<Answer> => {
    const runId = sent.length;
    serving.track(runId, files);
    await serving.serve({channel: RUNTIME_CHANNEL, type: 'read-data-file', requestId: 0, runId, path});
    const answer = sent.at(-1)?.answer;
    if (answer === undefined) {
      throw new Error('The serving sent no answer.');
    }
    return answer;
  };
  return {serving, serve, sent};
}
