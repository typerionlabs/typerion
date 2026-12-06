import '#/index.css';
import axe from 'axe-core';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Meter} from '#/Meter.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Scheme = 'light' | 'dark';

/*
 * Constants.
 */

const LABEL = 'Publishing time today';
const DETAIL = 'Resets today at 4:00 PM.';

/** WCAG 1.4.11's floor for the parts of a graphic a reader must tell apart. */
const NON_TEXT_CONTRAST = 3;

const SCHEMES: readonly Scheme[] = ['light', 'dark'];

const surface = css({backgroundColor: 'surface', width: 'readableColumn'});

/*
 * Tests.
 */

afterEach(() => {
  document.documentElement.classList.remove(...SCHEMES);
});

test('names its value, its words and its line beneath, and fills in proportion', async () => {
  const screen = await render(
    <div className={surface}>
      <Meter label={LABEL} value={8} maxValue={32} valueText="8 of 32 min used" detail={DETAIL} />
    </div>
  );
  const meter = screen.getByRole('meter', {name: LABEL});
  await expect.element(meter).toHaveAttribute('aria-valuetext', '8 of 32 min used');
  await expect.element(meter).toHaveAccessibleDescription(DETAIL);
  const {track, fill} = readBar(meter.element());
  expect(fill.getBoundingClientRect().width).toBeCloseTo(track.clientWidth / 4, 0);
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('a pending meter announces no value and moves nothing when its value lands', async () => {
  const pending = <Meter label={LABEL} value={undefined} maxValue={30} valueText={undefined} detail={' '} />;
  const screen = await render(<div className={surface}>{pending}</div>);
  expect(screen.container.querySelector('[role="meter"]')).toBeNull();
  const root = screen.container.firstElementChild?.firstElementChild as HTMLElement;
  expect(root.getAttribute('aria-busy')).toBe('true');
  const before = [...root.querySelectorAll('span')].map(readBox).slice(0, 4);
  await screen.rerender(
    <div className={surface}>
      <Meter
        label={LABEL}
        value={30}
        maxValue={30}
        valueText="30 of 30 min used"
        detail={DETAIL}
        tone="warning"
      />
    </div>
  );
  const loaded = screen.container.firstElementChild?.firstElementChild as HTMLElement;
  expect(loaded.getBoundingClientRect().height).toBe(root.getBoundingClientRect().height);
  expect(
    [...loaded.querySelectorAll('span')]
      .map(readBox)
      .slice(0, 4)
      .map(box => box.y)
  ).toEqual(before.map(box => box.y));
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test.each(SCHEMES)(
  'in %s, the track’s edge stands 3:1 from the surface and each fill 3:1 from the track',
  async scheme => {
    document.documentElement.classList.add(scheme);
    const screen = await render(
      <div className={surface}>
        <Meter label="Standard" value={10} maxValue={20} valueText="10 of 20" />
        <Meter label="Warning" value={18} maxValue={20} valueText="18 of 20" tone="warning" />
      </div>
    );
    for (const name of ['Standard', 'Warning']) {
      const {track, fill} = readBar(screen.getByRole('meter', {name}).element());
      const background = readColor(getComputedStyle(screen.container.firstElementChild!).backgroundColor);
      const trackStyle = getComputedStyle(track);
      expect(computeContrast(readColor(trackStyle.borderTopColor), background)).toBeGreaterThanOrEqual(
        NON_TEXT_CONTRAST
      );
      expect(
        computeContrast(
          readColor(getComputedStyle(fill).backgroundColor),
          readColor(trackStyle.backgroundColor)
        )
      ).toBeGreaterThanOrEqual(NON_TEXT_CONTRAST);
    }
  }
);

/*
 * Helpers.
 */

function readBar(meter: Element) {
  const track = meter.lastElementChild as HTMLElement;
  const fill = track.firstElementChild as HTMLElement;
  return {track, fill};
}

function readBox(element: Element) {
  const {x, y, width, height} = element.getBoundingClientRect();
  return {x, y, width, height};
}

/** An opaque `rgb()` color's channels, from 0 to 255. */
function readColor(value: string): readonly number[] {
  const channels = /^rgba?\((\d+), (\d+), (\d+)(?:, 1)?\)$/.exec(value);
  if (channels === null) {
    throw new Error(`Expected an opaque rgb() color, got ${value}.`);
  }
  return channels.slice(1).map(Number);
}

/** WCAG's contrast ratio between two sRGB colors. */
function computeContrast(first: readonly number[], second: readonly number[]): number {
  const [lighter, darker] = [computeLuminance(first), computeLuminance(second)].toSorted((a, b) => b - a);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

function computeLuminance(channels: readonly number[]): number {
  const [red = 0, green = 0, blue = 0] = channels.map(channel => {
    const value = channel / 255;
    return value <= 0.040_45 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
