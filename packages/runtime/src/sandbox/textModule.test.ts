import {afterEach, describe, expect, test} from 'vite-plus/test';

import {beginTracking, computed, effect, signal} from '#/sandbox/signals.ts';
import {createTextModule} from '#/sandbox/textModule.ts';
import {MAX_CELL_TEXT_LENGTH, MAX_CELL_TEXT_VALUES} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const disposers = new Set<() => void>();

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.clear();
});

describe('createTextModule', () => {
  test('owns signal subscriptions separately from the cell body and coalesces changes in value order', async () => {
    const text = createTextHarness();
    const first = signal('first');
    const second = signal('second');
    const invalidations: {count: number} = {count: 0};
    const body = beginTracking(() => {
      invalidations.count += 1;
    });
    text.module.display(first, second, null, true);
    body.end();
    disposers.add(body.dispose);

    first.set('next');
    second.set('last');
    await Promise.resolve();

    expect(text.state.messages).toEqual([
      ['first', 'second', '', 'true'],
      ['next', 'last', '', 'true']
    ]);
    expect(invalidations.count).toBe(0);
  });

  test('removes subscriptions and suppresses an already queued update when its run retires', async () => {
    const text = createTextHarness();
    const value = signal(1);
    const reads = {count: 0};
    const displayed = computed(() => {
      reads.count += 1;
      return value.get();
    });
    text.module.display(displayed);
    value.set(2);
    text.retire();
    await Promise.resolve();
    value.set(3);
    await Promise.resolve();

    expect(reads.count).toBe(1);
    expect(text.state.messages).toEqual([['1']]);
    expect(() => text.module.display('late')).toThrow('run ended');
  });

  test('refuses excess counts without reading signals and throws initial over-budget output to the author', () => {
    const text = createTextHarness();
    const unread = computed(() => {
      throw new Error('Must not read this signal.');
    });
    expect(() =>
      text.module.display(...Array.from({length: MAX_CELL_TEXT_VALUES + 1}, () => unread))
    ).toThrow(`at most ${MAX_CELL_TEXT_VALUES} values`);
    const oversized = createTextHarness();
    expect(() => oversized.module.display('x'.repeat(MAX_CELL_TEXT_LENGTH), 'y')).toThrow(
      `at most ${MAX_CELL_TEXT_LENGTH} UTF-16`
    );
    expect(text.state.messages).toEqual([]);
    expect(text.state.errors).toHaveLength(1);
    expect(oversized.state.messages).toEqual([]);
    expect(oversized.state.errors).toHaveLength(1);
  });

  test('refuses an oversized first text value before reading a suffix computed', () => {
    const text = createTextHarness();
    const reads = {count: 0};
    const suffix = computed(() => {
      reads.count += 1;
      throw new Error('The refused suffix was read.');
    });

    expect(() => text.module.display('x'.repeat(MAX_CELL_TEXT_LENGTH + 1), suffix)).toThrow(
      `at most ${MAX_CELL_TEXT_LENGTH} UTF-16`
    );
    expect(reads.count).toBe(0);
    expect(text.state.messages).toEqual([]);
    expect(text.state.errors).toHaveLength(1);
    expect(String(text.state.errors[0])).toContain(`at most ${MAX_CELL_TEXT_LENGTH} UTF-16`);
  });

  test('refuses an oversized live prefix before refreshing a dirty suffix computed', async () => {
    const text = createTextHarness();
    const prefix = signal('small');
    const version = signal(0);
    const reads = {count: 0};
    const suffix = computed(() => {
      reads.count += 1;
      if (version.get() > 0) {
        throw new Error('The refused suffix was refreshed.');
      }
      return 'suffix';
    });
    text.module.display(prefix, suffix);
    prefix.set('x'.repeat(MAX_CELL_TEXT_LENGTH + 1));
    version.set(1);
    await Promise.resolve();

    expect(reads.count).toBe(1);
    expect(text.state.messages).toEqual([['small', 'suffix']]);
    expect(text.state.errors).toHaveLength(1);
    expect(String(text.state.errors[0])).toContain(`at most ${MAX_CELL_TEXT_LENGTH} UTF-16`);
  });

  test('attributes a later oversized signal value to its cell and stops further display effects', async () => {
    const text = createTextHarness();
    const value = signal('small');
    text.module.display(value);
    value.set('x'.repeat(MAX_CELL_TEXT_LENGTH + 1));
    await Promise.resolve();
    value.set('recovered');
    await Promise.resolve();

    expect(text.state.messages).toEqual([['small']]);
    expect(text.state.errors).toHaveLength(1);
    expect(String(text.state.errors[0])).toContain(`at most ${MAX_CELL_TEXT_LENGTH} UTF-16`);
    expect(() => text.module.display('late')).toThrow('run ended');
  });

  test('keeps a failed initial display from leaving a subscription behind', async () => {
    const text = createTextHarness();
    const value = signal('x'.repeat(MAX_CELL_TEXT_LENGTH + 1));
    expect(() => text.module.display(value)).toThrow('Text display');
    value.set('small');
    await Promise.resolve();

    expect(text.state.messages).toEqual([]);
    expect(text.state.errors).toHaveLength(1);
  });
});

/*
 * Helpers.
 */

function createTextHarness() {
  const state: {isActive: boolean; messages: readonly (readonly string[])[]; errors: readonly unknown[]} = {
    isActive: true,
    messages: [],
    errors: []
  };
  const stops = new Set<() => void>();
  const retire = (): void => {
    state.isActive = false;
    for (const stop of stops) {
      stop();
    }
    stops.clear();
  };
  disposers.add(retire);
  const module = createTextModule({
    effect: run => {
      const stop = effect(run);
      stops.add(stop);
      return stop;
    },
    checkIsActive: () => state.isActive,
    onText: values => {
      state.messages = [...state.messages, values];
    },
    onError: error => {
      state.errors = [...state.errors, error];
      retire();
    }
  });
  return {module, state, retire};
}
