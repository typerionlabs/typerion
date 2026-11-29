import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {SegmentedControl} from '#/SegmentedControl.tsx';

/*
 * Types.
 */

type Theme = 'system' | 'light' | 'dark';

/*
 * Constants.
 */

const THEMES = [
  {id: 'system', label: 'System'},
  {id: 'light', label: 'Light'},
  {id: 'dark', label: 'Dark'}
] as const;

/** A finger's reach on a coarse pointer, and a bar control's height, in CSS pixels. */
const TOUCH_TARGET_PX = 44;
const BAR_HEIGHT_PX = 32;

/*
 * Tests.
 */

test("under a finger, each option reaches a full target past the track, which keeps a bar's height", async () => {
  const screen = await render(<ThemeChoice />);
  const track = screen.getByRole('radiogroup', {name: 'Appearance'}).element();

  const reaches = [...track.querySelectorAll('[data-segment]')].map(option =>
    Number.parseFloat(getComputedStyle(option, '::after').height)
  );

  expect(reaches.every(height => height >= TOUCH_TARGET_PX)).toBe(true);
  expect(track.getBoundingClientRect().height).toBe(BAR_HEIGHT_PX);
});

/*
 * Helpers.
 */

function ThemeChoice() {
  const [theme, setTheme] = useState<Theme>('system');
  return <SegmentedControl label="Appearance" options={THEMES} selected={theme} onChange={setTheme} />;
}
