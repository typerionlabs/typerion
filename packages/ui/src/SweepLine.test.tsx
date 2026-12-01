import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp} from 'vitest/browser';

import {SWEEP_DELAY_MS, SweepLine} from '#/SweepLine.tsx';

/*
 * Tests.
 */

test('work shorter than the delay never sweeps, and each run waits its own delay', async () => {
  const line = await renderLine();
  const draw = await renderLineControls(line);
  await draw.run();
  await draw.advance(SWEEP_DELAY_MS - 1);
  expect(line.element.hasAttribute('data-active')).toBe(false);
  await draw.rest();
  await draw.advance(SWEEP_DELAY_MS);
  expect(line.element.hasAttribute('data-active')).toBe(false);
  await draw.run();
  await draw.advance(SWEEP_DELAY_MS - 1);
  expect(line.element.hasAttribute('data-active')).toBe(false);
  await draw.advance(1);
  expect(line.element.hasAttribute('data-active')).toBe(true);
  expect(line.element.getAnimations({subtree: true})).not.toHaveLength(0);
  await draw.rest();
  expect(line.element.hasAttribute('data-active')).toBe(false);
});

test('under reduced motion a slow run tints the line and nothing animates', async () => {
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [{name: 'prefers-reduced-motion', value: 'reduce'}]
  });
  onTestFinished(async () => {
    await cdp().send('Emulation.setEmulatedMedia', {features: []});
  });
  const line = await renderLine();
  const draw = await renderLineControls(line);
  const resting = getComputedStyle(line.element).backgroundColor;
  await draw.run();
  await draw.advance(SWEEP_DELAY_MS);
  expect(line.element.hasAttribute('data-active')).toBe(true);
  expect(getComputedStyle(line.element).backgroundColor).not.toBe(resting);
  expect(line.element.getAnimations({subtree: true})).toEqual([]);
});

/*
 * Helpers.
 */

type Line = {
  readonly element: HTMLElement;
  readonly rerender: (isRunning: boolean) => Promise<void>;
};

async function renderLine(): Promise<Line> {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const draw = (isRunning: boolean) => (
    <div style={{position: 'relative', width: 200}}>
      <SweepLine isRunning={isRunning} />
    </div>
  );
  const screen = await render(draw(false));
  return {
    element: screen.container.querySelector<HTMLElement>('[data-sweep-line]')!,
    rerender: async isRunning => {
      await screen.rerender(draw(isRunning));
    }
  };
}

/** Runs and rests the line, and moves fake time on, each waiting for the page to paint. */
async function renderLineControls(line: Line) {
  return {
    run: () => line.rerender(true),
    rest: () => line.rerender(false),
    advance: async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  };
}
