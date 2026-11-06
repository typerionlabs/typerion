import '#/index.css';
import {useLayoutEffect, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {EARLY_PRESS_ATTRIBUTE} from '#/earlyInput.ts';
import {pauseGlyph, playGlyph} from '#/glyphs.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {NativeButton, NativeIconButton} from '#/NativeButton.tsx';

/*
 * Tests.
 */

test('a press before the page hydrates is kept, and presses made then count as one', async () => {
  const server = renderOnServer(<Clock />);
  const button = page.getByRole('button', {name: 'Play clock'});

  await userEvent.click(button);
  await userEvent.click(button);
  await server.hydrate();

  await expect.element(page.getByRole('button', {name: 'Pause clock'})).toBeVisible();
  await expect
    .element(page.getByRole('button', {name: 'Pause clock'}))
    .not.toHaveAttribute(EARLY_PRESS_ATTRIBUTE);
});

test('a press as the page hydrates, before its effects run, counts beside the one made before', async () => {
  const onPress = vi.fn();
  const server = renderOnServer(
    <>
      <NativeButton onPress={onPress}>Restart</NativeButton>
      <PressOnCommit />
    </>
  );

  await userEvent.click(page.getByRole('button', {name: 'Restart'}));
  await server.hydrate();

  expect(onPress).toHaveBeenCalledTimes(2);
});

test('once the page has hydrated, each press is one press', async () => {
  const onPress = vi.fn();
  const screen = await render(<NativeButton onPress={onPress}>Restart</NativeButton>);

  await userEvent.click(screen.getByRole('button', {name: 'Restart'}));
  await userEvent.click(screen.getByRole('button', {name: 'Restart'}));

  expect(onPress).toHaveBeenCalledTimes(2);
});

test('an icon-only button takes a press before hydration, and once hydrated shows its name without describing itself', async () => {
  const onPress = vi.fn();
  const server = renderOnServer(<NativeIconButton glyph={playGlyph} label="Play clock" onPress={onPress} />);

  await userEvent.click(page.getByRole('button', {name: 'Play clock'}));
  await server.hydrate();
  expect(onPress).toHaveBeenCalledTimes(1);
  const button = page.getByRole('button', {name: 'Play clock'});
  await userEvent.unhover(button);
  await userEvent.hover(button);

  await expect.element(page.getByRole('tooltip')).toHaveTextContent('Play clock');
  await expect.element(button).not.toHaveAttribute('aria-describedby');
});

test('an icon-only button, available or not, gives its tooltip a focusable trigger without a warning', async () => {
  const warn = vi.spyOn(console, 'warn');
  onTestFinished(() => warn.mockRestore());
  const screen = await render(
    <>
      <NativeIconButton glyph={playGlyph} label="Play clock" onPress={() => undefined} />
      <NativeIconButton glyph={pauseGlyph} label="Pause clock" isDisabled onPress={() => undefined} />
    </>
  );

  await userEvent.keyboard('{Tab}');

  await expect.element(screen.getByRole('tooltip')).toHaveTextContent('Play clock');
  expect(warn).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

/** Presses the page's button as hydration commits, between its layout and its passive effects. */
function PressOnCommit() {
  useLayoutEffect(() => {
    document.querySelector<HTMLButtonElement>(`button[${EARLY_PRESS_ATTRIBUTE}]`)?.click();
  }, []);
  return undefined;
}

/** A clock's play button, which reads Pause once the clock plays. */
function Clock() {
  const [isPlaying, setIsPlaying] = useState(false);
  const verb = isPlaying ? 'Pause' : 'Play';
  return (
    <NativeButton size="sm" aria-label={`${verb} clock`} onPress={() => setIsPlaying(playing => !playing)}>
      {verb}
    </NativeButton>
  );
}
