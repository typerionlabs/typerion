import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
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

/** How far two insets may differ, as a renderer rounds a fraction of a pixel. */
const TOLERANCE_PX = 0.5;

/*
 * Tests.
 */

test('Tab and arrows only move focus, while Space and Enter choose', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <SegmentedControl label="Appearance" options={THEMES} selected="system" onChange={onChange} />
  );

  await userEvent.keyboard('{Tab}{ArrowRight}');
  await expect.element(screen.getByRole('radio', {name: 'Light'})).toHaveFocus();
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.keyboard(' ');
  expect(onChange).toHaveBeenLastCalledWith('light');
  await userEvent.keyboard('{ArrowRight}{Enter}');
  expect(onChange).toHaveBeenLastCalledWith('dark');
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
  await expect
    .element(screen.getByRole('radio', {name: 'Light', exact: true}))
    .toHaveAttribute('aria-disabled', 'true');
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

  await userEvent.click(screen.getByText('Dark', {exact: true}));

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
  const lightFace = light.element();
  const darkFace = dark.element();
  const inactiveColor = getComputedStyle(darkFace).color;
  const track = screen.getByRole('radiogroup', {name: 'Appearance'}).element();
  const pill = readPill(track);
  const restingBox = pill.getBoundingClientRect();
  onTestFinished(() => {
    for (const animation of pill.getAnimations()) {
      animation.cancel();
    }
  });
  expect((await axe.run(screen.container)).violations).toEqual([]);

  await userEvent.click(darkFace);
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
  const lightBox = lightFace.getBoundingClientRect();
  const labelCenter = lightBox.left + lightBox.width / 2;
  expect(Math.abs(pausedBox.left - restingBox.left)).toBeLessThanOrEqual(TOLERANCE_PX);
  expect(pausedBox.left).toBeLessThan(labelCenter);
  expect(pausedBox.right).toBeGreaterThan(labelCenter);
  expect((await axe.run(screen.container)).violations).toEqual([]);

  for (const animation of motions) {
    animation.finish();
  }
  await Promise.all(motions.map(animation => animation.finished));
  await expect.poll(() => getComputedStyle(lightFace).color).toBe(inactiveColor);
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
