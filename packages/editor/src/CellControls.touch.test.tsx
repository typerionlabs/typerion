import '#/index.css';
import type {ControlDescriptor} from '@typerionlabs/runtime';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page} from 'vitest/browser';

import {CellControls} from '#/CellControls.tsx';

/*
 * Constants.
 */

const PHONE_HEIGHT = 844;
const DESKTOP_WIDTH = 1280;
const TOUCH_TARGET_PX = 44;
const HIT_EDGE_INSET_PX = 1;
const CONTROLS: readonly ControlDescriptor[] = [
  {kind: 'play', id: 0, label: 'Clock', isPlaying: false},
  {kind: 'button', id: 1, label: 'Random amount', value: 0}
];

/*
 * Tests.
 */

test.each([320, 390])('at %spx, clock targets do not activate their neighbours', async width => {
  await page.viewport(width, PHONE_HEIGHT);
  onTestFinished(async () => {
    await page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT);
  });
  const onChange = vi.fn();
  const screen = await render(
    <div style={{padding: TOUCH_TARGET_PX}}>
      <CellControls cellName="controls" controls={CONTROLS} onChange={onChange} />
    </div>
  );
  await document.fonts.ready;
  const reach = TOUCH_TARGET_PX / 2 - HIT_EDGE_INSET_PX;
  for (const name of ['Play Clock', 'Restart Clock']) {
    const button = screen.getByRole('button', {name}).element();
    const box = button.getBoundingClientRect();
    const centreX = box.left + box.width / 2;
    const centreY = box.top + box.height / 2;
    for (const [x, y] of [
      [centreX - reach, centreY],
      [centreX + reach, centreY],
      [centreX, centreY - reach],
      [centreX, centreY + reach]
    ]) {
      expect(button.contains(document.elementFromPoint(x, y)), `${name} at ${x}, ${y}`).toBe(true);
    }
  }
  const play = screen.getByRole('button', {name: 'Play Clock'});
  const box = play.element().getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const point = {
    x: (frame?.left ?? 0) + (box.left + box.width / 2) * scale,
    y: (frame?.top ?? 0) + (box.top + box.height / 2 + reach) * scale
  };
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]});
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  expect(onChange).toHaveBeenCalledExactlyOnceWith(0, {isPlaying: true});
});
