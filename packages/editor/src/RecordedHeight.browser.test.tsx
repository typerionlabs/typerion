import '#/index.css';
import {
  computeRecordedPictureRange,
  RECORDED_PICTURE_WIDTHS
} from '@typerionlabs/format/recorded-picture-widths';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp} from 'vitest/browser';

import {DrawingPending, PendingBetweenCaptures} from '#/RecordedHeight.tsx';

/*
 * Constants.
 */

const RESERVED_HEIGHT = 300;

/*
 * Tests.
 */

afterEach(async () => {
  await cdp().send('Emulation.setEmulatedMedia', {features: []});
});

for (const motion of ['no-preference', 'reduce']) {
  test(`pending is a named spinner alone, visible and centered with ${motion} motion`, async () => {
    await cdp().send('Emulation.setEmulatedMedia', {
      features: [{name: 'prefers-reduced-motion', value: motion}]
    });
    const screen = await render(
      <div style={{display: 'grid', height: RESERVED_HEIGHT}}>
        <DrawingPending />
      </div>
    );
    const status = screen.getByRole('status', {name: 'Loading the view…'});
    await expect.element(status).toHaveAccessibleName('Loading the view…');
    const pending = status.element();
    expect(pending.textContent).toBe('');
    expect(screen.container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(getComputedStyle(pending).opacity).toBe('1');
    const spinner = pending.querySelector('svg')!;
    expect(getComputedStyle(spinner).opacity).toBe('1');
    const box = pending.getBoundingClientRect();
    const glyph = spinner.getBoundingClientRect();
    expect(box.height).toBe(RESERVED_HEIGHT);
    expect(glyph.x + glyph.width / 2).toBeCloseTo(box.x + box.width / 2, 0);
    expect(glyph.y + glyph.height / 2).toBeCloseTo(box.y + box.height / 2, 0);
    expect(spinner.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(getComputedStyle(spinner).animationName === 'none').toBe(motion === 'reduce');
  });
}

test('the pending form shows in a box between a picture’s capture widths and hides where a capture shows', async () => {
  const between = RECORDED_PICTURE_WIDTHS.slice(1).map((width, index) => {
    const below = computeRecordedPictureRange(RECORDED_PICTURE_WIDTHS[index]!).maxWidth;
    return Math.round((below + computeRecordedPictureRange(width).minWidth) / 2);
  });
  for (const [width, isShown] of [
    ...RECORDED_PICTURE_WIDTHS.map(width => [width, false] as const),
    ...between.map(width => [width, true] as const)
  ]) {
    const screen = await render(
      <div style={{display: 'grid', width, height: RESERVED_HEIGHT}}>
        <PendingBetweenCaptures widths={RECORDED_PICTURE_WIDTHS} />
      </div>
    );
    const status = screen.container.querySelector('[role="status"]')!;
    expect(status.getBoundingClientRect().height, `${width}px`).toBe(isShown ? RESERVED_HEIGHT : 0);
    await screen.unmount();
  }
});

test('a picture without capture widths, which draws at any width, shows no pending form over it', async () => {
  const screen = await render(
    <div style={{display: 'grid', width: 560, height: RESERVED_HEIGHT}}>
      <PendingBetweenCaptures widths={undefined} />
    </div>
  );
  expect(screen.container.querySelector('[role="status"]')).toBeNull();
});
