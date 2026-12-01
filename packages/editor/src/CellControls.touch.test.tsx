import '#/index.css';
import type {ControlDescriptor} from '@typerionlabs/runtime';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page} from 'vitest/browser';

import {CellControls} from '#/CellControls.tsx';
import {NINE_CONTROLS} from '#/controlSet.fixture.ts';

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
const LONG_NAME = ' between seeds';
/** A phone card's content: the screen less the page's gutters, the card's borders and its padding. */
const CARD_INSET_PX = 58;

/** One control of every kind that names itself, each with a name too long to share its row. */
const NAMED_CONTROLS: readonly ControlDescriptor[] = [
  ...NINE_CONTROLS.map(control => ({...control, label: `${control.label}${LONG_NAME}`})),
  {
    kind: 'slider',
    id: 20,
    label: `Angle${LONG_NAME}`,
    min: 0,
    max: 360,
    step: 0.001,
    value: 128.814,
    defaultValue: 137.508,
    unit: 'deg',
    scale: 'linear',
    isReversed: false
  },
  {kind: 'toggle', id: 21, label: `Fill${LONG_NAME}`, value: true},
  {
    kind: 'choice',
    id: 22,
    label: `Ink${LONG_NAME}`,
    options: ['blue', 'red'].map(ink => ({value: ink, label: ink, icon: undefined})),
    value: 'blue'
  },
  {
    kind: 'choice',
    id: 23,
    label: `Day${LONG_NAME}`,
    options: ['1', '2', '3', '4', '5', '6', '7'].map(day => ({value: day, label: day, icon: undefined})),
    value: '1'
  },
  {kind: 'play', id: 24, label: `Sweep${LONG_NAME}`, isPlaying: false},
  {
    kind: 'file',
    id: 25,
    label: `Data${LONG_NAME}`,
    accept: [],
    count: 'one',
    key: 'upload:25',
    revision: 0,
    value: []
  },
  {
    kind: 'chartPick',
    id: 26,
    bindingId: 'days',
    label: undefined,
    axes: [{kind: 'number', channel: 'x', title: `Day${LONG_NAME}`, extent: [-0.5, 370]}],
    value: [{kind: 'all'}]
  }
];

/*
 * Tests.
 */

test.each([320, 390])(
  'at %spx, every control kind shows its whole name, clear of its value and Reset',
  async width => {
    await page.viewport(width, PHONE_HEIGHT);
    onTestFinished(async () => {
      await page.viewport(DESKTOP_WIDTH, PHONE_HEIGHT);
    });
    const screen = await render(
      <div style={{width: width - CARD_INSET_PX}}>
        <CellControls cellName="seeds" controls={NAMED_CONTROLS} onChange={() => undefined} />
      </div>
    );
    await document.fonts.ready;
    const list = screen.getByRole('list', {name: 'Controls of cell seeds'}).element();
    const names = [...list.querySelectorAll<HTMLElement>('label, span, legend')].filter(
      element => element.childElementCount === 0 && element.textContent.endsWith(LONG_NAME)
    );
    expect(names).toHaveLength(NAMED_CONTROLS.length);
    for (const name of names) {
      expect(name.scrollWidth, name.textContent).toBeLessThanOrEqual(name.clientWidth);
      expect(getComputedStyle(name).textOverflow).not.toBe('ellipsis');
      const box = name.getBoundingClientRect();
      const row = name.parentElement!;
      // A switch's native input is visually hidden in its row, so only what a reader sees is compared.
      const shown = [...row.querySelectorAll<HTMLElement>('input, button')].filter(
        neighbour => getComputedStyle(neighbour.parentElement!).clipPath === 'none'
      );
      for (const neighbour of shown) {
        const other = neighbour.getBoundingClientRect();
        const overlaps =
          other.left < box.right &&
          other.right > box.left &&
          other.top < box.bottom &&
          other.bottom > box.top;
        expect(overlaps, `${name.textContent} and ${neighbour.getAttribute('aria-label')}`).toBe(false);
      }
    }
  }
);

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
