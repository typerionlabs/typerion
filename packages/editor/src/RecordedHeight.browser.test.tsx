import '#/index.css';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp} from 'vitest/browser';

import {DrawingPending} from '#/RecordedHeight.tsx';

/*
 * Constants.
 */

const APPEAR_DELAY_MS = 150;
const RESERVED_HEIGHT = 300;

/*
 * Tests.
 */

afterEach(async () => {
  await cdp().send('Emulation.setEmulatedMedia', {features: []});
});

for (const motion of ['no-preference', 'reduce']) {
  test(`pending is a named spinner alone, delayed and centered with ${motion} motion`, async () => {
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
    const appearance = pending.getAnimations()[0]!;
    appearance.pause();
    appearance.currentTime = APPEAR_DELAY_MS - 1;
    expect(getComputedStyle(pending).opacity).toBe('0');
    appearance.currentTime = APPEAR_DELAY_MS;
    expect(getComputedStyle(pending).opacity).toBe('1');
    const spinner = pending.querySelector('svg')!;
    const box = pending.getBoundingClientRect();
    const glyph = spinner.getBoundingClientRect();
    expect(box.height).toBe(RESERVED_HEIGHT);
    expect(glyph.x + glyph.width / 2).toBeCloseTo(box.x + box.width / 2, 0);
    expect(glyph.y + glyph.height / 2).toBeCloseTo(box.y + box.height / 2, 0);
    expect(spinner.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(getComputedStyle(spinner).animationName === 'none').toBe(motion === 'reduce');
    if (motion === 'reduce') {
      expect(getComputedStyle(spinner).opacity).toBe('1');
    }
  });
}
