import '#/index.css';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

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

/** `Mod+E` as this computer writes it. */
const MODE_SHORTCUT_TEXT = navigator.userAgent.includes('Mac') ? '⌘E' : 'Ctrl+E';

/** A finger's reach on a coarse pointer, and a bar control's height, in CSS pixels. */
const TOUCH_TARGET_PX = 44;
const BAR_HEIGHT_PX = 32;

/** How far two insets may differ, as a renderer rounds a fraction of a pixel. */
const TOLERANCE_PX = 0.5;

/*
 * Tests.
 */

test('Tab into the control keeps the choice, and the arrow keys choose the option they move to', async () => {
  const onChange = vi.fn();
  await render(<SegmentedControl label="Appearance" options={THEMES} selected="light" onChange={onChange} />);

  await userEvent.keyboard('{Tab}');
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.keyboard('{ArrowRight}');

  expect(onChange).toHaveBeenCalledWith('dark');
});

test('the pill sits evenly inset under the chosen option, and slides only when the choice changes', async () => {
  const screen = await render(<ThemeChoice />);
  const track = screen.getByRole('radiogroup', {name: 'Appearance'}).element();
  const pill = readPill(track);
  await expect.poll(() => readUnevenness(track, pill)).toBeLessThanOrEqual(TOLERANCE_PX);
  expect(pill.hasAttribute('data-slide')).toBe(false);

  await userEvent.click(screen.getByRole('radio', {name: 'Dark'}));

  expect(pill.hasAttribute('data-slide')).toBe(true);
  await expect.poll(() => readUnevenness(track, pill)).toBeLessThanOrEqual(TOLERANCE_PX);
});

test('options shown as icons are squares, each named, and a hover shows the name and the shortcut', async () => {
  const screen = await render(
    <SegmentedControl
      label="Mode"
      show="icon"
      shortcut="Mod+E"
      options={MODES}
      selected="edit"
      onChange={() => undefined}
    />
  );
  const preview = screen.getByRole('radio', {name: 'Preview'});
  const box = preview.element().getBoundingClientRect();
  expect(box.width).toBe(box.height);

  // A real mouse crosses the page on its way, so React Aria knows it's a mouse before it arrives.
  await userEvent.hover(document.body);
  await userEvent.hover(preview);

  await expect.element(screen.getByRole('tooltip')).toHaveTextContent(`Preview${MODE_SHORTCUT_TEXT}`);
  await expect.element(preview).not.toHaveAttribute('aria-describedby');
  await expect
    .element(screen.getByRole('radiogroup', {name: 'Mode'}))
    .toHaveAttribute('aria-keyshortcuts', 'Meta+E Control+E');
});

test("under a finger, each option reaches a full target past the track, which keeps a bar's height", async () => {
  // A touch screen's coarse pointer, which media emulation alone can't give.
  await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 1});
  onTestFinished(async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: false});
  });
  const screen = await render(<ThemeChoice />);
  const track = screen.getByRole('radiogroup', {name: 'Appearance'}).element();

  const reaches = [...track.querySelectorAll('[data-segment]')].map(option =>
    Number.parseFloat(getComputedStyle(option, '::after').height)
  );

  expect(reaches.every(height => height >= TOUCH_TARGET_PX)).toBe(true);
  expect(track.getBoundingClientRect().height).toBe(BAR_HEIGHT_PX);
});

test('under a finger, an option shown as its icon alone reaches a full target both ways', async () => {
  await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 1});
  onTestFinished(async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: false});
  });
  const screen = await render(
    <SegmentedControl label="Mode" show="icon" options={MODES} selected="edit" onChange={() => undefined} />
  );

  const reach = getComputedStyle(screen.getByRole('radio', {name: 'Preview'}).element(), '::after');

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

function readPill(track: Element): Element {
  const pill = track.querySelector('[data-pill]');
  if (pill === null) {
    throw new Error('The track has no pill.');
  }
  return pill;
}

/**
 * How much the room between the pill and the track's edge differs across the three sides it faces that
 * edge. The pill sits under an end option, so its side toward the others is no inset.
 */
function readUnevenness(track: Element, pill: Element): number {
  const outer = track.getBoundingClientRect();
  const inner = pill.getBoundingClientRect();
  const sides = [
    Math.min(inner.left - outer.left, outer.right - inner.right),
    inner.top - outer.top,
    outer.bottom - inner.bottom
  ];
  return Math.max(...sides) - Math.min(...sides);
}
