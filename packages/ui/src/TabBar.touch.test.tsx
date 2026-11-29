import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {tapFinger} from '#/pointer.fixture.ts';
import {TabBar} from '#/TabBar.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;
const TOLERANCE_PX = 1;

/*
 * Tests.
 */

test('touch chooses a tab and moves its underline without leaving hover behind', async () => {
  const screen = await render(
    <div style={{width: 320}}>
      <TabBar
        label="Editors"
        defaultValue="ts"
        tabs={[
          {value: 'ts', label: 'TypeScript', panel: <p>Script</p>},
          {value: 'html', label: 'HTML', panel: <p>Markup</p>},
          {value: 'css', label: 'CSS', panel: <p>Styles</p>}
        ]}
      />
    </div>
  );
  const bar = screen.getByRole('radiogroup').element();
  const indicator = bar.querySelector('[data-tab-indicator]')!;
  for (const label of ['CSS', 'HTML', 'TypeScript']) {
    const input = screen.getByRole('radio', {name: label});
    const face = input.element().closest('label')!;
    const box = face.getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(box.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    await tapFinger(face);
    await expect.element(input).toBeChecked();
    expect(face.hasAttribute('data-hovered')).toBe(false);
    await expect
      .poll(() => {
        const mark = indicator.getBoundingClientRect();
        const selected = face.getBoundingClientRect();
        return Math.max(Math.abs(mark.left - selected.left), Math.abs(mark.right - selected.right));
      })
      .toBeLessThanOrEqual(TOLERANCE_PX);
  }
});
