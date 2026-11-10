import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {editGlyph, previewGlyph} from '#/glyphs.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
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

test('an unavailable choice leaves the native tab order and reads as unavailable without hover', async () => {
  const screen = await render(
    <>
      <Button>Before</Button>
      <SegmentedControl label="Appearance" options={THEMES} selected="light" onChange={vi.fn()} isDisabled />
      <Button>After</Button>
    </>
  );
  await userEvent.click(screen.getByRole('button', {name: 'Before', exact: true}));
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'After', exact: true})).toHaveFocus();
  await expect.element(screen.getByRole('radio', {name: 'Light', exact: true})).toBeDisabled();
  const track = screen.getByRole('radiogroup', {name: 'Appearance'}).element();
  expect(Number(getComputedStyle(track).opacity)).toBeLessThan(1);
  expect((await axe.run(screen.container)).violations).toEqual([]);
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

test('a moving pill keeps inactive text readable while its native transition is paused', async () => {
  await cdp().send('Animation.enable');
  onTestFinished(async () => {
    await cdp().send('Animation.setPlaybackRate', {playbackRate: 1});
    await cdp().send('Animation.disable');
    await emulateReaderMode('light');
  });
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [
      {name: 'prefers-color-scheme', value: 'dark'},
      {name: 'prefers-reduced-motion', value: 'no-preference'}
    ]
  });
  await cdp().send('Animation.setPlaybackRate', {playbackRate: 0});
  const screen = await render(
    <main>
      <h1>Appearance</h1>
      <ThemeChoice initial="light" />
    </main>
  );
  await document.fonts.ready;
  await userEvent.hover(document.body);
  const light = screen.getByRole('radio', {name: 'Light'});
  const dark = screen.getByRole('radio', {name: 'Dark'});
  const inactiveColor = getComputedStyle(dark.element()).color;
  const track = screen.getByRole('radiogroup', {name: 'Appearance'}).element();
  const pill = readPill(track);
  const restingBox = pill.getBoundingClientRect();
  onTestFinished(() => {
    for (const animation of pill.getAnimations()) {
      animation.cancel();
    }
  });
  expect((await axe.run(screen.container)).violations).toEqual([]);

  await userEvent.click(dark);
  const motions = pill.getAnimations();
  const transform = motions.find(
    animation => animation instanceof CSSTransition && animation.transitionProperty === 'transform'
  );
  if (transform === undefined) {
    throw new Error('Choosing Dark did not start a native pill transform transition.');
  }
  for (const animation of motions) {
    animation.pause();
    animation.currentTime = 0;
  }
  await expect.element(light).not.toBeChecked();
  await expect.element(dark).toBeChecked();
  const pausedBox = pill.getBoundingClientRect();
  const lightBox = light.element().getBoundingClientRect();
  const labelCenter = lightBox.left + lightBox.width / 2;
  expect(Math.abs(pausedBox.left - restingBox.left)).toBeLessThanOrEqual(TOLERANCE_PX);
  expect(pausedBox.left).toBeLessThan(labelCenter);
  expect(pausedBox.right).toBeGreaterThan(labelCenter);
  expect((await axe.run(screen.container)).violations).toEqual([]);

  for (const animation of motions) {
    animation.finish();
  }
  await Promise.all(motions.map(animation => animation.finished));
  await expect.poll(() => getComputedStyle(light.element()).color).toBe(inactiveColor);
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

  await expect
    .element(screen.getByRole('tooltip', {includeHidden: true}))
    .toHaveTextContent(`Preview${MODE_SHORTCUT_TEXT}`);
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

function ThemeChoice({initial = 'system'}: {initial?: Theme}) {
  const [theme, setTheme] = useState<Theme>(initial);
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
