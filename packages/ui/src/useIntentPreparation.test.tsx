import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {useIntentPreparation} from '#/useIntentPreparation.ts';

/*
 * Types.
 */

type Timing = Parameters<typeof useIntentPreparation>[1];

/*
 * Tests.
 */

test('idle preparations run one at a time, each after the one before has loaded', async () => {
  const started: string[] = [];
  const first = createGate();
  await render(
    <>
      <Prepared name="menu" onPrepare={() => record(started, 'menu', first.promise)} />
      <Prepared name="dialog" onPrepare={() => record(started, 'dialog')} />
    </>
  );
  await expect.poll(() => started).toEqual(['menu']);
  await waitForIdle();
  expect(started).toEqual(['menu']);

  first.resolve();

  await expect.poll(() => started).toEqual(['menu', 'dialog']);
});

test("a page's own bar prepares ahead of what queued before it", async () => {
  const started: string[] = [];
  const holding = createGate();
  const held = <Prepared key="held" name="held" onPrepare={() => record(started, 'held', holding.promise)} />;
  const screen = await render(<>{[held]}</>);
  await expect.poll(() => started).toEqual(['held']);
  await screen.rerender(
    <>
      {[
        held,
        <Prepared key="dialog" name="dialog" onPrepare={() => record(started, 'dialog')} />,
        <Prepared key="share" name="share" timing="first" onPrepare={() => record(started, 'share')} />
      ]}
    </>
  );

  holding.resolve();

  await expect.poll(() => started).toEqual(['held', 'share', 'dialog']);
});

test('a large surface prepares only on intent, never at idle', async () => {
  const started: string[] = [];
  const screen = await render(
    <>
      <Prepared name="report" timing="intent" onPrepare={() => record(started, 'report')} />
      <Prepared name="share" onPrepare={() => record(started, 'share')} />
    </>
  );
  await expect.poll(() => started).toEqual(['share']);
  await waitForIdle();
  expect(started).toEqual(['share']);

  await userEvent.hover(screen.getByRole('button', {name: 'report'}));

  expect(started).toEqual(['share', 'report']);
  await userEvent.unhover(screen.getByRole('button', {name: 'report'}));
});

test('a load that never settles holds the queue only for a while', async () => {
  // Idle time comes when the browser has it, which a test runner's own work can hold off, so idle is
  // stubbed to come at once and only the wait for the stalled load is measured.
  vi.stubGlobal('requestIdleCallback', (run: () => void) => window.setTimeout(run, 0));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const started: string[] = [];
  const shared = createGate();
  await render(
    <>
      <Prepared
        name="stalled"
        onPrepare={() => record(started, 'stalled', new Promise<void>(() => undefined))}
      />
      <Prepared
        name="share"
        onPrepare={() => {
          started.push('share');
          shared.resolve();
        }}
      />
    </>
  );

  await shared.promise;

  expect(started).toEqual(['stalled', 'share']);
});

test('a visitor saving data gets no idle preparation, and intent still prepares', async () => {
  Object.defineProperty(navigator, 'connection', {value: {saveData: true}, configurable: true});
  try {
    const started: string[] = [];
    const screen = await render(<Prepared name="share" onPrepare={() => record(started, 'share')} />);
    await waitForIdle();
    await waitForIdle();
    expect(started).toEqual([]);

    await userEvent.hover(screen.getByRole('button', {name: 'share'}));

    expect(started).toEqual(['share']);
    await userEvent.unhover(screen.getByRole('button', {name: 'share'}));
  } finally {
    Reflect.deleteProperty(navigator, 'connection');
  }
});

/*
 * Helpers.
 */

function Prepared({name, timing, onPrepare}: {name: string; timing?: Timing; onPrepare: () => unknown}) {
  const intent = useIntentPreparation(onPrepare, timing);
  return (
    <button type="button" {...intent}>
      {name}
    </button>
  );
}

/** @sideEffect Adds `name` to `started`. */
function record(started: string[], name: string, loading?: Promise<void>): Promise<void> | undefined {
  started.push(name);
  return loading;
}

/** Resolves after the browser's next idle period, which the queue also waits for. */
async function waitForIdle(): Promise<void> {
  const idle = createGate();
  requestIdleCallback(() => idle.resolve());
  await idle.promise;
}

/** A promise and the function that settles it. */
function createGate(): {readonly promise: Promise<void>; readonly resolve: () => void} {
  const gate: {resolve: () => void} = {resolve: () => undefined};
  const promise = new Promise<void>(resolve => {
    gate.resolve = resolve;
  });
  return {promise, resolve: () => gate.resolve()};
}
