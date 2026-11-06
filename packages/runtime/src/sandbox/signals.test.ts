import {describe, expect, test} from 'vite-plus/test';

import {beginTracking, computed, effect, setEffectErrorHandler, signal} from '#/sandbox/signals.ts';

/*
 * Tests.
 */

describe('signals', () => {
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

    await settle();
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
function settle(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve));
}
