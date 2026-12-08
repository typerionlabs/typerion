import {expect, it, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {createDiagramScheduler} from '#/diagramScheduler.ts';
import type {DiagramDrawing} from '#/textTemplate.ts';

/*
 * Tests.
 */

it('coalesces changing sources and refuses late drawings before showing the newest result', async () => {
  const first = createDeferred<DiagramDrawing>();
  const newest = createDeferred<DiagramDrawing>();
  const draw = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(newest.promise);
  const publish = vi.fn();
  const scheduler = createDiagramScheduler(draw, publish);
  scheduler.start();
  scheduler.update([{language: 'dot', source: 'first'}], 'light');
  scheduler.update([{language: 'dot', source: 'skipped'}], 'light');
  scheduler.update([{language: 'dot', source: 'newest'}], 'light');
  expect(draw).toHaveBeenCalledTimes(1);
  first.resolve({svg: '<svg>old</svg>'});
  await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(2));
  expect(draw.mock.calls[1]?.[0]).toEqual({language: 'dot', source: 'newest'});
  expect(publish.mock.calls.some(call => call[0]?.[0]?.drawing?.svg === '<svg>old</svg>')).toBe(false);
  newest.resolve({svg: '<svg>newest</svg>'});
  await vi.waitFor(() =>
    expect(publish).toHaveBeenLastCalledWith([{drawing: {svg: '<svg>newest</svg>'}, isStale: false}])
  );
});

it('keeps a good drawing stale during an edit and failure, then clears the problem on recovery', async () => {
  const draw = vi
    .fn()
    .mockResolvedValueOnce({svg: '<svg>good</svg>'})
    .mockResolvedValueOnce({problem: 'Invalid graph'})
    .mockResolvedValueOnce({svg: '<svg>fixed</svg>'});
  const publish = vi.fn();
  const scheduler = createDiagramScheduler(draw, publish);
  scheduler.start();
  scheduler.update([{language: 'dot', source: 'good'}], 'light');
  await vi.waitFor(() =>
    expect(publish).toHaveBeenLastCalledWith([{drawing: {svg: '<svg>good</svg>'}, isStale: false}])
  );
  scheduler.update([{language: 'dot', source: 'bad'}], 'light');
  expect(publish).toHaveBeenLastCalledWith([{drawing: {svg: '<svg>good</svg>'}, isStale: true}]);
  await vi.waitFor(() =>
    expect(publish).toHaveBeenLastCalledWith([
      {drawing: {svg: '<svg>good</svg>'}, isStale: true, problem: 'Invalid graph'}
    ])
  );
  scheduler.update([{language: 'dot', source: 'bad'}], 'light');
  expect(draw).toHaveBeenCalledTimes(2);
  scheduler.update([{language: 'dot', source: 'fixed'}], 'light');
  await vi.waitFor(() =>
    expect(publish).toHaveBeenLastCalledWith([{drawing: {svg: '<svg>fixed</svg>'}, isStale: false}])
  );
});

it.each(['matching', 'edited', 'stopped'] as const)(
  'a late drawing replaces its deadline notice only for a %s surface',
  async state => {
    const late = createDeferred<DiagramDrawing>();
    const draw = vi
      .fn()
      .mockResolvedValueOnce({problem: 'Taking longer', pending: late.promise})
      .mockResolvedValueOnce({svg: '<svg>new source</svg>'});
    const publish = vi.fn();
    const scheduler = createDiagramScheduler(draw, publish);
    scheduler.start();
    scheduler.update([{language: 'mermaid', source: 'original'}], 'light');
    await vi.waitFor(() =>
      expect(publish).toHaveBeenLastCalledWith([
        {drawing: {problem: 'Taking longer', pending: late.promise}, isStale: false}
      ])
    );
    if (state === 'edited') {
      scheduler.update([{language: 'mermaid', source: 'edited'}], 'light');
    }
    if (state === 'stopped') {
      scheduler.stop();
    }
    publish.mockClear();
    late.resolve({svg: '<svg>late original</svg>'});
    if (state === 'stopped') {
      await late.promise;
      expect(publish).not.toHaveBeenCalled();
      return;
    }
    const svg = state === 'edited' ? '<svg>new source</svg>' : '<svg>late original</svg>';
    await vi.waitFor(() => expect(publish).toHaveBeenLastCalledWith([{drawing: {svg}, isStale: false}]));
    if (state === 'edited') {
      expect(publish.mock.calls.some(call => call[0]?.[0]?.drawing?.svg === '<svg>late original</svg>')).toBe(
        false
      );
    }
  }
);

it('does not publish after unmount, removal or a restarted lifecycle', async () => {
  const old = createDeferred<DiagramDrawing>();
  const draw = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue({svg: '<svg>current</svg>'});
  const publish = vi.fn();
  const scheduler = createDiagramScheduler(draw, publish);
  scheduler.start();
  scheduler.update([{language: 'dot', source: 'old'}], 'light');
  scheduler.stop();
  scheduler.start();
  scheduler.update([{language: 'dot', source: 'current'}], 'light');
  await vi.waitFor(() =>
    expect(publish).toHaveBeenLastCalledWith([{drawing: {svg: '<svg>current</svg>'}, isStale: false}])
  );
  const count = publish.mock.calls.length;
  old.resolve({svg: '<svg>retired</svg>'});
  await Promise.resolve();
  await Promise.resolve();
  expect(publish).toHaveBeenCalledTimes(count);
  scheduler.update([], 'light');
  expect(publish).toHaveBeenLastCalledWith([]);
});
