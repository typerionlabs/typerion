import {describe, expect, test} from 'vite-plus/test';

import {createBarrier} from '#/barrier.fixture.ts';
import {createRunScheduler} from '#/sandbox/runScheduler.ts';
import type {SchedulableStep, StepOutcome} from '#/sandbox/runScheduler.ts';

/*
 * Types.
 */

type Step = SchedulableStep & {readonly lane: string};
type Context = {readonly id: string; readonly epoch?: string};

/*
 * Tests.
 */

describe('run scheduler', () => {
  test('allows a later independent run to finish while an earlier lane is busy', async () => {
    const h = createHarness();
    const slow = h.scheduler.add({id: 'first'}, [step('slow', 'py')]);
    const fast = h.scheduler.add({id: 'second'}, [step('fast', 'ts'), step('next', 'ts', ['fast'])]);
    expect(h.events).toEqual(['start first:slow', 'start second:fast']);
    await h.settle('second:fast');
    await h.settle('second:next');
    await fast;
    expect(h.events).toEqual(['start first:slow', 'start second:fast', 'start second:next']);
    await h.settle('first:slow');
    await slow;
  });

  test('holds a resource transition until an earlier queued consumer completes', async () => {
    const h = createHarness();
    const first = h.scheduler.add({id: 'first', epoch: 'old'}, [
      step('input', 'ts'),
      step('consumer', 'py', ['input'])
    ]);
    const second = h.scheduler.add({id: 'second', epoch: 'new'}, [step('reset', 'r')]);
    const consumer = (_context: Context, item: Step): boolean => item.name === 'consumer';
    expect(h.scheduler.has(consumer)).toBe(true);
    expect(h.scheduler.findHasQueued(consumer)).toBe(true);
    expect(h.events).toEqual(['start first:input']);
    await h.settle('first:input');
    expect(h.scheduler.has(consumer)).toBe(true);
    expect(h.scheduler.findHasQueued(consumer)).toBe(false);
    expect(h.events.at(-1)).toBe('start first:consumer');
    await h.settle('first:consumer');
    expect(h.scheduler.has(consumer)).toBe(false);
    expect(h.events.at(-1)).toBe('start second:reset');
    await h.settle('second:reset');
    await Promise.all([first, second]);
  });

  test('orders the same cell across lanes', async () => {
    const h = createHarness();
    const first = h.scheduler.add({id: 'first'}, [step('cell', 'py')]);
    const second = h.scheduler.add({id: 'second'}, [step('cell', 'ts')]);
    expect(h.events).toEqual(['start first:cell']);
    await h.settle('first:cell');
    expect(h.events).toEqual(['start first:cell', 'start second:cell']);
    await h.settle('second:cell');
    await Promise.all([first, second]);
  });

  test('holds a newer writer until an older queued reader consumes its snapshot', async () => {
    const h = createHarness();
    const first = h.scheduler.add({id: 'first'}, [
      step('source', 'ts'),
      step('slow', 'py'),
      step('reader', 'ts', ['source', 'slow'])
    ]);
    await h.settle('first:source');
    const second = h.scheduler.add({id: 'second'}, [step('source', 'ts')]);
    expect(h.events).toEqual(['start first:source', 'start first:slow']);
    await h.settle('first:slow');
    expect(h.events.at(-1)).toBe('start first:reader');
    await h.settle('first:reader');
    expect(h.events.at(-1)).toBe('start second:source');
    await h.settle('second:source');
    await Promise.all([first, second]);
  });

  test('preserves diamond inputs and run order across lanes', async () => {
    const h = createHarness();
    const diamond = [
      step('top', 'ts'),
      step('left', 'py', ['top']),
      step('right', 'r', ['top']),
      step('bottom', 'ts', ['left', 'right'])
    ];
    const first = h.scheduler.add({id: 'first'}, diamond);
    await h.settle('first:top');
    expect(h.events.slice(-2)).toEqual(['start first:left', 'start first:right']);
    const second = h.scheduler.add({id: 'second'}, diamond);
    await h.settle('first:right');
    await h.settle('first:left');
    expect(h.events.at(-1)).toBe('start first:bottom');
    await h.settle('first:bottom');
    expect(h.events.at(-1)).toBe('start second:top');
    await h.settle('second:top');
    await h.settle('second:left');
    await h.settle('second:right');
    await h.settle('second:bottom');
    await Promise.all([first, second]);
  });

  test('keeps outcomes independent when the same context is reused', async () => {
    const h = createHarness();
    const context = {id: 'shared'};
    const first = h.scheduler.add(context, [step('source', 'py'), step('reader', 'ts', ['source'])]);
    const second = h.scheduler.add(context, [step('other', 'r', ['source'])]);
    await h.settle('shared:source', 'failed');
    expect(h.events).toContain('skip shared:reader by source');
    expect(h.events).toContain('start shared:other');
    await h.settle('shared:other');
    await Promise.all([first, second]);
  });

  test('prunes queued steps without cancelling running work or affecting reused names', async () => {
    const h = createHarness();
    const firstContext = {id: 'first'};
    const first = h.scheduler.add(firstContext, [step('running', 'py'), step('same', 'py')]);
    h.scheduler.prune((context, item) => context === firstContext && item.name === 'same');
    const second = h.scheduler.add({id: 'second'}, [step('same', 'ts')]);
    expect(h.events).toEqual(['start first:running', 'start second:same']);
    await h.settle('second:same');
    await second;
    await h.settle('first:running');
    await first;
  });

  test('pruning queued work stays busy until the active step finishes', async () => {
    const active = createBarrier<StepOutcome>();
    const states: string[] = [];
    const scheduler = createRunScheduler<Step, Context, string>({
      readLane: item => item.lane,
      checkHasConflict: () => false,
      runStep: () => active.promise,
      skipStep: () => undefined,
      onActivityChange: activity => states.push(activity)
    });
    const batch = scheduler.add({id: 'first'}, [step('running', 'py'), step('queued', 'py')]);
    scheduler.prune((_context, item) => item.name === 'queued');
    expect(states).toEqual(['busy']);
    active.resolve('finished');
    await batch;
    expect(states).toEqual(['busy', 'idle']);
  });

  test('rejects after remaining steps settle and continues unrelated batches when hooks throw', async () => {
    const free = createBarrier<StepOutcome>();
    const events: string[] = [];
    const scheduler = createRunScheduler<Step, Context, string>({
      readLane: item => item.lane,
      checkHasConflict: () => false,
      runStep: (_context, item) => {
        events.push(`start ${item.name}`);
        if (item.name === 'broken') {
          return Promise.reject(undefined);
        }
        return free.promise;
      },
      skipStep: (_context, item) => {
        events.push(`skip ${item.name}`);
        throw new Error('later failure');
      }
    });
    const failed = scheduler.add({id: 'first'}, [
      step('broken', 'py'),
      step('reader', 'ts', ['broken']),
      step('free', 'r')
    ]);
    const result = failed.then(
      () => 'resolved',
      reason => ({reason})
    );
    const other = scheduler.add({id: 'second'}, [step('other', 'ts')]);
    await Promise.resolve();
    expect(events).toEqual(['start broken', 'start free', 'start other', 'skip reader']);
    free.resolve('finished');
    await other;
    expect(await result).toEqual({reason: undefined});
  });
});

/*
 * Helpers.
 */

function step(name: string, lane: string, cellImports?: readonly string[]): Step {
  return {name, lane, cellImports};
}

function createHarness() {
  const events: string[] = [];
  const pending = new Map<string, {readonly resolve: (outcome: StepOutcome) => void}>();
  const scheduler = createRunScheduler<Step, Context, string>({
    readLane: item => item.lane,
    checkHasConflict: (context, item, earlierContext, earlier) =>
      item.name === 'reset' && earlier.lane === 'py' && context.epoch !== earlierContext.epoch,
    runStep: (context, item) => {
      const key = `${context.id}:${item.name}`;
      events.push(`start ${key}`);
      const barrier = createBarrier<StepOutcome>();
      pending.set(key, barrier);
      return barrier.promise;
    },
    skipStep: (context, item, blockedBy) => {
      events.push(`skip ${context.id}:${item.name} by ${blockedBy}`);
    }
  });
  async function settle(key: string, outcome: StepOutcome = 'finished'): Promise<void> {
    const barrier = pending.get(key);
    if (barrier === undefined) {
      throw new Error(`${key} is not running`);
    }
    pending.delete(key);
    barrier.resolve(outcome);
    await Promise.resolve();
  }
  return {scheduler, events, settle};
}
