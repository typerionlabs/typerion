import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {cleanup, render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {moveMouse} from '#/pointer.fixture.ts';
import {useIntentPreparation} from '#/useIntentPreparation.ts';

/*
 * Types.
 */

type Timing = Parameters<typeof useIntentPreparation>[1];

/*
 * Constants.
 */

const LOAD_WAIT_LIMIT_MS = 5000;
const IDLE_FALLBACK_MS = 1000;
const TWO_FRAMES_MS = 32;
const idleCallbacks = new Map<number, IdleRequestCallback>();
const idleHandle = {next: 0};

/*
 * Tests.
 */

beforeEach(async () => {
  // A replacement button can inherit the previous test's pointer, which is real preparation intent.
  await moveMouse({x: window.innerWidth - 1, y: window.innerHeight - 1});
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame']});
  vi.stubGlobal('requestIdleCallback', (run: IdleRequestCallback) => {
    idleHandle.next += 1;
    idleCallbacks.set(idleHandle.next, run);
    return idleHandle.next;
  });
  vi.stubGlobal('cancelIdleCallback', (handle: number) => idleCallbacks.delete(handle));
});

afterEach(async () => {
  // Unmount before restoring the scheduler. Even a failed assertion must release a held load's cap.
  try {
    await cleanup();
    await vi.runAllTimersAsync();
    expect(idleCallbacks.size).toBe(0);
  } finally {
    idleCallbacks.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

test('idle preparations run one at a time, each after the one before has loaded', async () => {
  const first = createGate();
  const prepare = vi.fn((name: string) => (name === 'menu' ? first.promise : undefined));
  await render(
    <>
      <Prepared onPrepare={() => prepare('menu')} />
      <Prepared onPrepare={() => prepare('dialog')} />
    </>
  );
  await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
  await runIdle();
  expect(prepare.mock.calls).toEqual([['menu']]);
  expect(idleCallbacks.size).toBe(0);

  first.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(prepare.mock.calls).toEqual([['menu']]);
  await runIdle();
  expect(prepare.mock.calls).toEqual([['menu'], ['dialog']]);
});

test("a page's own bar prepares ahead of what queued before it", async () => {
  const holding = createGate();
  const prepare = vi.fn((name: string) => (name === 'held' ? holding.promise : undefined));
  const held = <Prepared key="held" onPrepare={() => prepare('held')} />;
  const screen = await render(<>{[held]}</>);
  await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
  await runIdle();
  expect(prepare.mock.calls).toEqual([['held']]);
  await screen.rerender(
    <>
      {[
        held,
        <Prepared key="dialog" onPrepare={() => prepare('dialog')} />,
        <Prepared key="share" timing="first" onPrepare={() => prepare('share')} />
      ]}
    </>
  );
  expect(idleCallbacks.size).toBe(0);

  holding.resolve();
  await vi.advanceTimersByTimeAsync(0);
  await runIdle();
  expect(prepare.mock.calls).toEqual([['held'], ['share']]);
  await runIdle();
  expect(prepare.mock.calls).toEqual([['held'], ['share'], ['dialog']]);
});

test('a large surface prepares only on intent, never at idle', async () => {
  const prepare = vi.fn();
  const screen = await render(
    <>
      <PreparationButton name="report" timing="intent" onPrepare={() => prepare('report')} />
      <Prepared onPrepare={() => prepare('share')} />
    </>
  );
  await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
  await runIdle();
  await vi.advanceTimersByTimeAsync(LOAD_WAIT_LIMIT_MS);
  expect(prepare.mock.calls).toEqual([['share']]);
  expect(idleCallbacks.size).toBe(0);

  await userEvent.hover(screen.getByRole('button', {name: 'report'}));

  expect(prepare.mock.calls).toEqual([['share'], ['report']]);
  await userEvent.unhover(screen.getByRole('button', {name: 'report'}));
});

test('a load that never settles holds the queue only for a while', async () => {
  const stalled = createGate();
  const prepare = vi.fn((name: string) => (name === 'stalled' ? stalled.promise : undefined));
  await render(
    <>
      <Prepared onPrepare={() => prepare('stalled')} />
      <Prepared onPrepare={() => prepare('share')} />
    </>
  );
  await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
  await runIdle();
  await vi.advanceTimersByTimeAsync(LOAD_WAIT_LIMIT_MS - 1);
  expect(prepare.mock.calls).toEqual([['stalled']]);
  expect(idleCallbacks.size).toBe(0);

  await vi.advanceTimersByTimeAsync(1);
  await runIdle();
  expect(prepare.mock.calls).toEqual([['stalled'], ['share']]);

  stalled.resolve();
  await vi.advanceTimersByTimeAsync(LOAD_WAIT_LIMIT_MS);
  expect(prepare.mock.calls).toEqual([['stalled'], ['share']]);
  expect(idleCallbacks.size).toBe(0);
});

test('a visitor saving data gets no idle preparation, and intent still prepares', async () => {
  const connection = Object.getOwnPropertyDescriptor(navigator, 'connection');
  Object.defineProperty(navigator, 'connection', {value: {saveData: true}, configurable: true});
  try {
    const prepare = vi.fn();
    const screen = await render(<PreparationButton name="share" onPrepare={prepare} />);
    await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS + LOAD_WAIT_LIMIT_MS);
    expect(prepare).not.toHaveBeenCalled();
    expect(idleCallbacks.size).toBe(0);

    await userEvent.hover(screen.getByRole('button', {name: 'share'}));

    expect(prepare).toHaveBeenCalledOnce();
    await userEvent.unhover(screen.getByRole('button', {name: 'share'}));
  } finally {
    if (connection === undefined) {
      Reflect.deleteProperty(navigator, 'connection');
    } else {
      Object.defineProperty(navigator, 'connection', connection);
    }
  }
});

test('unmounting a waiting surface cancels its idle preparation', async () => {
  const prepare = vi.fn();
  const screen = await render(<Prepared onPrepare={prepare} />);
  await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
  expect(idleCallbacks.size).toBe(1);

  await screen.unmount();

  expect(idleCallbacks.size).toBe(0);
  await vi.advanceTimersByTimeAsync(LOAD_WAIT_LIMIT_MS);
  expect(prepare).not.toHaveBeenCalled();
});

test('unmounting one queued surface leaves the others in order', async () => {
  const holding = createGate();
  const prepare = vi.fn((name: string) => (name === 'held' ? holding.promise : undefined));
  const held = <Prepared key="held" onPrepare={() => prepare('held')} />;
  const share = <Prepared key="share" onPrepare={() => prepare('share')} />;
  const screen = await render(
    <>{[held, <Prepared key="removed" onPrepare={() => prepare('removed')} />, share]}</>
  );
  await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
  await runIdle();
  await screen.rerender(<>{[held, share]}</>);

  holding.resolve();
  await vi.advanceTimersByTimeAsync(0);
  await runIdle();

  expect(prepare.mock.calls).toEqual([['held'], ['share']]);
  expect(idleCallbacks.size).toBe(0);
});

test('a new preparation callback on rerender does not requeue a prepared surface', async () => {
  const prepare = vi.fn();
  const screen = await render(<Prepared onPrepare={() => prepare('before')} />);
  await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
  await screen.rerender(<Prepared onPrepare={() => prepare('latest')} />);
  await runIdle();
  expect(prepare.mock.calls).toEqual([['latest']]);

  await screen.rerender(<Prepared onPrepare={() => prepare('again')} />);
  await vi.advanceTimersByTimeAsync(LOAD_WAIT_LIMIT_MS);

  expect(prepare.mock.calls).toEqual([['latest']]);
  expect(idleCallbacks.size).toBe(0);
});

test('without idle callbacks, each preparation waits for the fallback after the previous load', async () => {
  vi.stubGlobal('requestIdleCallback', undefined);
  const first = createGate();
  const prepare = vi.fn((name: string) => (name === 'menu' ? first.promise : undefined));
  await render(
    <>
      <Prepared onPrepare={() => prepare('menu')} />
      <Prepared onPrepare={() => prepare('dialog')} />
    </>
  );
  await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
  await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_MS);
  expect(prepare.mock.calls).toEqual([['menu']]);
  await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_MS);
  expect(prepare.mock.calls).toEqual([['menu']]);

  first.resolve();
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_MS - 1);
  expect(prepare.mock.calls).toEqual([['menu']]);
  await vi.advanceTimersByTimeAsync(1);
  expect(prepare.mock.calls).toEqual([['menu'], ['dialog']]);
});

/*
 * Helpers.
 */

function Prepared({timing, onPrepare}: {timing?: Timing; onPrepare: () => unknown}) {
  useIntentPreparation(onPrepare, timing);
  return undefined;
}

function PreparationButton({
  name,
  timing,
  onPrepare
}: {
  name: string;
  timing?: Timing;
  onPrepare: () => unknown;
}) {
  const intent = useIntentPreparation(onPrepare, timing);
  return (
    <button type="button" {...intent}>
      {name}
    </button>
  );
}

/** @sideEffect Runs one idle step and settles promises without advancing time. */
async function runIdle(): Promise<void> {
  expect(idleCallbacks.size).toBe(1);
  const next = idleCallbacks.entries().next().value;
  if (next === undefined) {
    throw new Error('No idle preparation is scheduled.');
  }
  const [handle, run] = next;
  idleCallbacks.delete(handle);
  run({didTimeout: false, timeRemaining: () => 0});
  await vi.advanceTimersByTimeAsync(0);
}

/** A promise whose completion the test controls. */
function createGate(): {readonly promise: Promise<void>; readonly resolve: () => void} {
  const gate: {resolve: () => void} = {resolve: () => undefined};
  const promise = new Promise<void>(resolve => {
    gate.resolve = resolve;
  });
  return {promise, resolve: () => gate.resolve()};
}
