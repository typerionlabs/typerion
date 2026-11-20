import {afterEach, beforeEach, expect, it, vi} from 'vitest';

import {DIAGRAM_DEADLINE_MS, MAX_DIAGRAM_SOURCE_LENGTH} from '#/diagramLimits.ts';
import {MAX_DOT_SVG_LENGTH} from '#/dotProtocol.ts';
import type {DotRequest} from '#/dotProtocol.ts';
import {createDotWorkerClient} from '#/dotWorkerClient.ts';

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'performance']});
});
afterEach(() => {
  vi.useRealTimers();
});

it('terminates an unresponsive worker at the full-job deadline and starts a fresh worker for recovery', async () => {
  const first = new TestWorker();
  const next = new TestWorker();
  const createWorker = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(next);
  const draw = createDotWorkerClient(createWorker);
  const failed = draw({source: 'digraph { a -> b }', theme: 'light'});
  await vi.advanceTimersByTimeAsync(DIAGRAM_DEADLINE_MS);
  expect(await failed).toEqual({type: 'unavailable', problem: expect.stringContaining('5-second')});
  expect(first.terminate).toHaveBeenCalledTimes(1);
  const recovered = draw({source: 'digraph { a }', theme: 'dark'});
  first.reply({type: 'drawing', svg: '<svg>late</svg>'});
  next.reply({type: 'drawing', svg: '<svg>current</svg>'});
  expect(await recovered).toEqual({type: 'drawing', svg: '<svg>current</svg>'});
  expect(createWorker).toHaveBeenCalledTimes(2);
  expect(next.terminate).toHaveBeenCalledTimes(1);
});

it('gives each job its own deadline from when it starts, so time spent queued never fails it', async () => {
  const workers = Array.from({length: 4}, () => new TestWorker());
  const createWorker = vi.fn();
  for (const worker of workers) {
    createWorker.mockReturnValueOnce(worker);
  }
  const draw = createDotWorkerClient(createWorker);
  const drawings = workers.map((_, index) => draw({source: `digraph { n${index} }`, theme: 'light'}));
  for (const [index, worker] of workers.entries()) {
    await vi.advanceTimersByTimeAsync(DIAGRAM_DEADLINE_MS - 1);
    worker.reply({type: 'drawing', svg: `<svg>${index}</svg>`});
    await drawings[index];
    await Promise.resolve();
  }
  expect(await Promise.all(drawings)).toEqual(
    workers.map((_, index) => ({type: 'drawing', svg: `<svg>${index}</svg>`}))
  );
  expect(createWorker).toHaveBeenCalledTimes(4);
});

it('serializes native jobs rather than creating simultaneous WASM instances', async () => {
  const first = new TestWorker();
  const next = new TestWorker();
  const createWorker = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(next);
  const draw = createDotWorkerClient(createWorker);
  const a = draw({source: 'digraph { a }', theme: 'light'});
  const b = draw({source: 'digraph { b }', theme: 'light'});
  expect(createWorker).toHaveBeenCalledTimes(1);
  first.reply({type: 'drawing', svg: '<svg>first</svg>'});
  await a;
  await Promise.resolve();
  expect(first.terminate).toHaveBeenCalledTimes(1);
  expect(createWorker).toHaveBeenCalledTimes(2);
  next.reply({type: 'drawing', svg: '<svg>second</svg>'});
  expect(await b).toEqual({type: 'drawing', svg: '<svg>second</svg>'});
});

it.each([
  {type: 'drawing', svg: '<svg/>', unexpected: true},
  {type: 'drawing', svg: 'x'.repeat(MAX_DOT_SVG_LENGTH + 1)},
  {type: 'drawing', svg: ''},
  {type: 'problem', problem: ''},
  {type: 'unknown', svg: '<svg/>'}
])('refuses malformed or over-limit worker output and tears down its worker', async reply => {
  const worker = new TestWorker();
  const draw = createDotWorkerClient(() => worker);
  const result = draw({source: 'digraph { a }', theme: 'light'});
  worker.reply(reply);
  // Only an oversized drawing is the diagram's fault. A malformed reply is the worker's.
  const isOversized = (reply.svg?.length ?? 0) > MAX_DOT_SVG_LENGTH;
  expect((await result).type).toBe(isOversized ? 'problem' : 'unavailable');
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

it.each(['error', 'messageerror'])(
  'terminates a worker on %s and leaves the client restartable',
  async type => {
    const broken = new TestWorker();
    const healthy = new TestWorker();
    const createWorker = vi.fn().mockReturnValueOnce(broken).mockReturnValueOnce(healthy);
    const draw = createDotWorkerClient(createWorker);
    const failed = draw({source: 'digraph { a }', theme: 'light'});
    broken.dispatchEvent(new Event(type, {cancelable: true}));
    expect((await failed).type).toBe('unavailable');
    expect(broken.terminate).toHaveBeenCalledTimes(1);
    const recovered = draw({source: 'digraph { b }', theme: 'light'});
    healthy.reply({type: 'drawing', svg: '<svg>recovered</svg>'});
    expect(await recovered).toEqual({type: 'drawing', svg: '<svg>recovered</svg>'});
  }
);

it('handles startup and posting failures without keeping a worker or wedging later requests', async () => {
  const worker = new TestWorker();
  worker.postMessage.mockImplementationOnce(() => {
    throw new Error('post failed');
  });
  const createWorker = vi
    .fn()
    .mockImplementationOnce(() => {
      throw new Error('start failed');
    })
    .mockReturnValueOnce(worker);
  const draw = createDotWorkerClient(createWorker);
  expect((await draw({source: 'digraph { a }', theme: 'light'})).type).toBe('unavailable');
  expect((await draw({source: 'digraph { b }', theme: 'light'})).type).toBe('unavailable');
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

it('rejects an oversized or non-strict request before starting native work', async () => {
  const createWorker = vi.fn(() => new TestWorker());
  const draw = createDotWorkerClient(createWorker);
  const extra = {source: 'digraph { a }', theme: 'light' as const, unexpected: true};
  expect((await draw(extra)).type).toBe('problem');
  expect(await draw({source: 'x'.repeat(MAX_DIAGRAM_SOURCE_LENGTH + 1), theme: 'light'})).toMatchObject({
    type: 'problem',
    problem: expect.stringContaining(MAX_DIAGRAM_SOURCE_LENGTH.toLocaleString('en-US'))
  });
  expect(createWorker).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

class TestWorker extends EventTarget {
  readonly postMessage = vi.fn<(request: DotRequest) => void>();
  readonly terminate = vi.fn();

  reply(data: unknown): void {
    this.dispatchEvent(new MessageEvent('message', {data}));
  }
}
