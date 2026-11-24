import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {editGlyph, previewGlyph} from '#/glyphs.tsx';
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

const MODES = [
  {id: 'edit', label: 'Edit', icon: editGlyph},
  {id: 'preview', label: 'Preview', icon: previewGlyph}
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

test('under a finger, an option shown as its icon alone reaches a full target both ways', async () => {
  const screen = await render(
    <SegmentedControl label="Mode" show="icon" options={MODES} selected="edit" onChange={() => undefined} />
  );

  const face = screen.getByRole('radio', {name: 'Preview'}).element().closest('label')!;
  const reach = getComputedStyle(face, '::after');

  expect(Number.parseFloat(reach.width)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(Number.parseFloat(reach.height)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
});

/*
 * Helpers.
 */

function ThemeChoice() {
  const [theme, setTheme] = useState<Theme>('system');
  return <SegmentedControl label="Appearance" options={THEMES} selected={theme} onChange={setTheme} />;
}
