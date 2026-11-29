import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {pressMouse, readTouchReach, releaseMouse, tapFinger} from '#/pointer.fixture.ts';
import {TabBar} from '#/TabBar.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;
const TOLERANCE_PX = 1;
const HIT_EDGE_INSET_PX = 1;

/*
 * Tests.
 */

for (const shape of ['rounded', 'sharp'] as const) {
  test(`${shape} touch chooses a tab without leaving hover behind`, async () => {
    const screen = await render(
      <div style={{width: 320, padding: TOUCH_TARGET_PX}}>
        <TabBar
          label="Editors"
          defaultValue="ts"
          tabs={[
            {value: 'ts', label: 'TS', panel: <p>Script</p>},
            {value: 'html', label: 'HTML', panel: <p>Markup</p>},
            {value: 'css', label: 'CSS', panel: <p>Styles</p>}
          ]}
        />
      </div>
    );
    const bar = screen.getByRole('radiogroup').element();
    bar.parentElement!.setAttribute('data-tab-tint-shape', shape);
    const indicator = bar.querySelector('[data-tab-indicator]')!;
    for (const label of ['CSS', 'HTML', 'TS']) {
      const input = screen.getByRole('radio', {name: label});
      const face = input.element().closest('label')!;
      const reach = readTouchReach(face);
      expect(Math.round(reach.width)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
      expect(Math.round(reach.height)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
      await tapFinger(face);
      await expect.element(input).toBeChecked();
      expect(face.hasAttribute('data-hovered')).toBe(false);
      expect(getComputedStyle(face).backgroundImage).toBe('none');
      expect(getComputedStyle(face, '::before').content).toBe('none');
      await expect
        .poll(() => {
          const mark = indicator.getBoundingClientRect();
          const selected = face.getBoundingClientRect();
          return Math.max(Math.abs(mark.left - selected.left), Math.abs(mark.right - selected.right));
        })
        .toBeLessThanOrEqual(TOLERANCE_PX);
      if (label === 'TS') {
        await tapFinger(screen.getByRole('radio', {name: 'HTML'}).element().closest('label')!);
        const box = face.getBoundingClientRect();
        const point = {
          x: box.right - reach.width + HIT_EDGE_INSET_PX,
          y: box.top + box.height / 2
        };
        expect(point.x).toBeLessThan(box.left);
        await pressMouse(point);
        await releaseMouse(point);
        await expect.element(input).toBeChecked();
      }
    }
  });
}
