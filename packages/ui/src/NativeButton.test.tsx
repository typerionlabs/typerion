import '#/index.css';
import {useLayoutEffect, useState} from 'react';
import type {ReactNode} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {EARLY_PRESS_ATTRIBUTE} from '#/earlyInput.ts';
import {playGlyph} from '#/glyphs.tsx';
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

for (const [kind, Button] of [
  [
    'text',
    (props: {onPress: () => void; isDisabled: boolean}) => <NativeButton {...props}>Restart</NativeButton>
  ],
  [
    'icon',
    (props: {onPress: () => void; isDisabled: boolean}) => (
      <NativeIconButton {...props} glyph={playGlyph} label="Restart" />
    )
  ]
] as const) {
  test(`a ${kind} button drops a press queued before it hydrates disabled`, async () => {
    const onPress = vi.fn();
    const server = renderOnServer(<InitiallyDisabledButton Button={Button} onPress={onPress} />);
    const button = page.getByRole('button', {name: 'Restart'}).element() as HTMLButtonElement;
    button.disabled = false;
    await userEvent.click(page.elementLocator(button));
    button.disabled = true;

    await server.hydrate();
    expect(onPress).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole('button', {name: 'Enable'}));
    expect(onPress).not.toHaveBeenCalled();
    await userEvent.click(page.elementLocator(button));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test.each(['button', 'fieldset'] as const)(
    `a ${kind} button drops the current press when adoption disables its %s through React`,
    async disabledTarget => {
      const onPress = vi.fn();
      function Page() {
        const [isDisabled, setIsDisabled] = useState(false);
        return (
          <>
            <button type="button" onClick={() => setIsDisabled(false)}>
              Enable
            </button>
            <fieldset disabled={disabledTarget === 'fieldset' && isDisabled}>
              <Button
                isDisabled={disabledTarget === 'button' && isDisabled}
                onPress={() => {
                  onPress();
                  setIsDisabled(true);
                }}
              />
              <PressOnCommit />
            </fieldset>
          </>
        );
      }
      const server = renderOnServer(<Page />);
      const button = page.getByRole('button', {name: 'Restart'});
      await userEvent.click(button);
      await server.hydrate();

      expect(onPress).toHaveBeenCalledTimes(1);
      await userEvent.click(page.getByRole('button', {name: 'Enable'}));
      await userEvent.click(button);
      expect(onPress).toHaveBeenCalledTimes(2);
    }
  );
}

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

  await expect.element(page.getByRole('tooltip', {includeHidden: true})).toHaveTextContent('Play clock');
  await expect.element(button).not.toHaveAttribute('aria-describedby');
});

test('holding back an icon tooltip closes it without disabling the action', async () => {
  const onPress = vi.fn();
  const draw = (tooltip: 'available' | 'held') => (
    <NativeIconButton
      glyph={playGlyph}
      label="Play clock"
      isTooltipDisabled={tooltip === 'held'}
      onPress={onPress}
    />
  );
  const screen = await render(draw('available'));
  const button = screen.getByRole('button', {name: 'Play clock'});
  const tip = page.getByRole('tooltip', {includeHidden: true});
  await userEvent.hover(button);
  await expect.element(tip).toBeVisible();
  await screen.rerender(draw('held'));
  await expect.element(tip).not.toBeInTheDocument();
  await button.click();
  expect(onPress).toHaveBeenCalledOnce();
  await screen.rerender(draw('available'));
  await userEvent.unhover(button);
  await userEvent.hover(button);
  await expect.element(tip).toBeVisible();
});

/*
 * Helpers.
 */

function InitiallyDisabledButton({
  Button,
  onPress
}: {
  Button: (props: {onPress: () => void; isDisabled: boolean}) => ReactNode;
  onPress: () => void;
}) {
  const [isDisabled, setIsDisabled] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setIsDisabled(false)}>
        Enable
      </button>
      <Button onPress={onPress} isDisabled={isDisabled} />
    </>
  );
}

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
