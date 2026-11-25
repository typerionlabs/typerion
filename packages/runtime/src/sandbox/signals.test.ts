import {describe, expect, test, vi} from 'vite-plus/test';

import {beginTracking, computed, effect, setEffectErrorHandler, signal} from '#/sandbox/signals.ts';

/*
 * Tests.
 */

describe('signals', () => {
  test('protects object payloads while replacement still notifies readers', async () => {
    const value = signal({nested: {n: 1}});
    const seen: number[] = [];
    const stop = effect(() => {
      seen.push(value.get().nested.n);
    });
    expect(() => {
      value.get().nested.n = 2;
    }).toThrow(TypeError);
    value.set({nested: {n: 3}});
    await settle();
    expect(() => {
      value.get().nested.n = 4;
    }).toThrow(TypeError);
    stop();
    expect(seen).toEqual([1, 3]);
  });

  test('protects computed payloads on each recomputation', () => {
    const count = signal(1);
    const value = computed(() => ({nested: {n: count.get()}}));
    expect(() => {
      value.get().nested.n = 2;
    }).toThrow(TypeError);
    count.set(3);
    expect(value.get().nested.n).toBe(3);
    expect(() => {
      value.get().nested.n = 4;
    }).toThrow(TypeError);
  });

  test('an effect runs again once per batch of changes, after its cleanup', async () => {
    const width = signal(1);
    const height = signal(1);
    const area = computed(() => width.get() * height.get());
    const seen: string[] = [];
    const stop = effect(() => {
      seen.push(`area ${area.get()}`);
      return () => seen.push('cleanup');
    });

    width.set(2);
    height.set(3);
    await settle();
    stop();

    expect(seen).toEqual(['area 1', 'cleanup', 'area 6', 'cleanup']);
  });

  test('an effect that counts its own runs runs once for each change it read', async () => {
    const trigger = signal(0);
    const runs = signal(0);
    const stop = effect(() => {
      trigger.get();
      runs.set(runs.get() + 1);
    });

    trigger.set(1);
    await settle();
    trigger.set(2);
    await settle();
    stop();

    expect(runs.get()).toBe(3);
  });

  test('does not invoke an effect disposed while refreshing its computed dependency', async () => {
    const trigger = signal(0);
    const seen: number[] = [];
    const cleanups = {count: 0};
    const value = computed(() => {
      const current = trigger.get();
      if (current === 1) {
        stop();
      }
      return current;
    });
    const stop = effect(() => {
      seen.push(value.get());
      return () => {
        cleanups.count += 1;
      };
    });

    trigger.set(1);
    await settle();

    expect(seen).toEqual([0]);
    expect(cleanups.count).toBe(1);
    trigger.set(2);
    await settle();
    stop();
    expect(seen).toEqual([0]);
    expect(cleanups.count).toBe(1);
  });

  test('does not refresh or reactivate late computed reads after stopping inside its callback', async () => {
    const trigger = signal(0);
    const source = signal(0);
    const reads = {count: 0};
    const cleanups: string[] = [];
    const late = computed(() => {
      reads.count += 1;
      return source.get();
    });
    const stop = effect(() => {
      if (trigger.get() === 0) {
        return () => {
          cleanups.push('initial');
        };
      }
      stop();
      late.get();
      // A disposed finalizer must neither refresh nor activate this now-stale computed.
      source.set(1);
      return () => {
        cleanups.push('stopped');
      };
    });

    trigger.set(1);
    await settle();

    expect(reads.count).toBe(1);
    expect(cleanups).toEqual(['initial', 'stopped']);
    source.set(2);
    await settle();
    stop();
    expect(reads.count).toBe(1);
    expect(cleanups).toEqual(['initial', 'stopped']);
  });

  test('keeps dormant computed dependency versions when its last observer stops during refresh', async () => {
    const amount = signal(1);
    const previous = signal(4);
    const current = signal(8);
    const reads = {count: 0};
    const value = computed(() => {
      reads.count += 1;
      if (amount.get() === 2) {
        stop();
        return current.get();
      }
      return previous.get();
    });
    const stop = effect(() => {
      value.get();
    });

    amount.set(2);
    await settle();
    expect(value.get()).toBe(8);
    expect(reads.count).toBe(2);
    current.set(9);
    expect(value.get()).toBe(9);
    expect(reads.count).toBe(3);
    previous.set(5);
    expect(value.get()).toBe(9);
    expect(reads.count).toBe(3);
    stop();
  });

  test('does not activate later computed dependencies after deactivation during relinking', async () => {
    const amount = signal(1);
    const firstInput = signal(0);
    const laterInput = signal(0);
    const laterReads = {count: 0};
    const first = computed(() => {
      const value = firstInput.get();
      if (value === 1) {
        stop();
      }
      return value;
    });
    const later = computed(() => {
      laterReads.count += 1;
      return laterInput.get();
    });
    const value = computed(() => {
      if (amount.get() === 1) {
        return 0;
      }
      const result = first.get() + later.get();
      firstInput.set(1);
      laterInput.set(1);
      return result;
    });
    const seen: number[] = [];
    const stop = effect(() => {
      seen.push(value.get());
    });

    amount.set(2);
    await settle();

    expect(laterReads.count).toBe(1);
    expect(seen).toEqual([0]);
    stop();
  });

  test('does not activate reads collected after a body tracker is disposed', async () => {
    const source = signal(0);
    const reads = {count: 0};
    const invalidations: unknown[] = [];
    const value = computed(() => {
      reads.count += 1;
      return source.get();
    });
    const tracking = beginTracking(change => invalidations.push(change));
    tracking.dispose();
    value.get();
    source.set(1);
    tracking.end();
    await settle();

    expect(reads.count).toBe(1);
    expect(invalidations).toEqual([]);
  });

  test('a tracker invalidates once, for a change that came before it ended too, and names it', async () => {
    const count = signal(1);
    const invalidations: unknown[] = [];
    const tracking = beginTracking(change => invalidations.push(change));

    count.get();
    count.set(2);
    tracking.end();
    await settle();
    count.set(3);
    await settle();

    expect(invalidations).toEqual([{timing: 'during-body', signals: [count]}]);
  });

  test('effects that set what each other read stop, and say so', async () => {
    const errors: unknown[] = [];
    setEffectErrorHandler(error => errors.push(error));
    const ping = signal(0);
    const pong = signal(0);
    const stops = [effect(() => pong.set(ping.get() + 1)), effect(() => ping.set(pong.get() + 1))];

    await vi.waitFor(() =>
      expect(String(errors[0])).toContain('Effects kept setting signals for one another without settling')
    );
    for (const stop of stops) {
      stop();
    }

    expect(String(errors[0])).toContain('Effects kept setting signals for one another without settling');
  });
});

/*
 * Helpers.
 */

/** Waits past the microtasks the effects run in. */
async function settle(): Promise<void> {
  await Promise.resolve();
}
