import '#/index.css';
import {useRef, useState} from 'react';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import type {ButtonProps} from '#/Button.tsx';
import {ButtonLink} from '#/ButtonLink.tsx';
import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {IconButton} from '#/IconButton.tsx';
import {emulateReaderMode, READER_MODES} from '#/media.fixture.ts';
import {NativeButton} from '#/NativeButton.tsx';
import {expectOverlayFeedback} from '#/overlayFeedback.fixture.ts';
import {emulateTouchScreen, hoverMouse, moveMouse, readTouchReach} from '#/pointer.fixture.ts';
import {Popover} from '#/Popover.tsx';

/*
 * Constants.
 */

/** Each size's one-line height on a fine pointer, and on a touch screen, in CSS pixels. */
const HEIGHTS = {sm: {fine: 28, coarse: 28}, md: {fine: 32, coarse: 44}} as const;

/** Narrower than the long label below, so it wraps. */
const NARROW_WIDTH = 120;

const LONG_LABEL = 'Import PLACES from cell:a-cell-whose-name-is-long';

/** A row too narrow for the long label beside a neighbor that keeps its width, as a wordmark does. */
const SHARED_ROW_WIDTH = 240;

const NEIGHBOR_WIDTH = 96;

/** A small icon button keeps its face on a touch screen, and a medium one grows to a finger's size. */
const ICON_COARSE = {sm: 28, md: 44} as const;

const LONGEST_WORD = 'notebooks';

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

const WORDS_LABEL = `Open ${LONGEST_WORD} here`;

const VIEWPORT_INSET_PX = 1;

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

test('a button takes keyboard focus and presses with Enter and Space', async () => {
  const onPress = vi.fn();
  const screen = await render(<Button onPress={onPress}>Save</Button>);
  const button = screen.getByRole('button', {name: 'Save'});

  await userEvent.keyboard('{Tab}');
  await expect.element(button).toHaveFocus();
  // React Aria marks focus that came from the keyboard, which the focus ring is drawn on.
  await expect.element(button).toHaveAttribute('data-focus-visible');

  await userEvent.keyboard('{Enter}');
  await userEvent.keyboard(' ');
  expect(onPress).toHaveBeenCalledTimes(2);
});

test('in forced colors, a button rings only once focus reaches it from the keyboard', async () => {
  await emulateReaderMode('forced colors');
  const screen = await render(<Button>Save</Button>);
  const button = screen.getByRole('button', {name: 'Save'}).element();
  expect(getComputedStyle(button).outlineStyle).toBe('none');

  await userEvent.keyboard('{Tab}');

  expect(getComputedStyle(button).outlineStyle).toBe('solid');
});

test.each(['sm', 'md'] as const)(
  'a one-line %s button keeps its height, with an icon or without',
  async size => {
    const screen = await render(
      <div>
        <Button size={size}>Save</Button>
        <Button size={size}>
          <Icon glyph={checkGlyph} />
          Save
        </Button>
      </div>
    );
    const buttons = screen.getByRole('button').elements();
    expect(readHeights(buttons)).toEqual([HEIGHTS[size].fine, HEIGHTS[size].fine]);

    await emulateTouchScreen();
    await expect
      .poll(() => readHeights(screen.getByRole('button').elements()))
      .toEqual([HEIGHTS[size].coarse, HEIGHTS[size].coarse]);
  }
);

test.each(['sm', 'md'] as const)(
  'a %s icon button keeps both sides on a fine pointer and a touch screen',
  async size => {
    const screen = await render(<IconButton size={size} glyph={checkGlyph} label="Done" />);
    const button = screen.getByRole('button', {name: 'Done'}).element();
    expect(readSides(button)).toEqual([HEIGHTS[size].fine, HEIGHTS[size].fine]);

    await emulateTouchScreen();
    await expect.poll(() => readSides(button)).toEqual([ICON_COARSE[size], ICON_COARSE[size]]);
  }
);

test("a small button keeps its face on a touch screen and reaches a finger's size past it", async () => {
  await emulateTouchScreen();
  const screen = await render(<Button size="sm">Update</Button>);
  const button = screen.getByRole('button', {name: 'Update'}).element();

  expect(button.getBoundingClientRect().height).toBe(HEIGHTS.sm.coarse);
  expect(readTouchReach(button).height).toBe(TOUCH_TARGET_PX);
});

test('a label longer than its container wraps inside it, with room above and below its lines', async () => {
  const screen = await render(
    <div style={{width: `${NARROW_WIDTH}px`}}>
      <Button size="sm">{LONG_LABEL}</Button>
    </div>
  );
  const button = screen.getByRole('button', {name: LONG_LABEL}).element();
  const box = button.getBoundingClientRect();
  const style = getComputedStyle(button);
  expect(box.width).toBeLessThanOrEqual(NARROW_WIDTH);
  expect(box.height).toBeGreaterThan(HEIGHTS.sm.fine);
  expect(Number.parseFloat(style.paddingTop)).toBeGreaterThan(0);
  expect(style.paddingTop).toBe(style.paddingBottom);
});

test('a button sized to its content is as wide as its longest word, never narrower', async () => {
  const screen = await render(
    <div style={{display: 'grid', gridTemplateColumns: 'min-content'}}>
      <Button size="sm">{WORDS_LABEL}</Button>
    </div>
  );
  const button = screen.getByRole('button', {name: WORDS_LABEL}).element();
  const word = document.createElement('span');
  word.textContent = LONGEST_WORD;
  button.append(word);
  const wordWidth = word.getBoundingClientRect().width;
  word.remove();
  expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(wordWidth);
});

test.each(['Button', 'NativeButton', 'ButtonLink'] as const)(
  "a %s's plain-text label that truncates stays on one line and ends in an ellipsis",
  async component => {
    const screen = await render(
      <div style={{display: 'flex', width: `${NARROW_WIDTH}px`}}>{renderTruncating(component)}</div>
    );
    const role = component === 'ButtonLink' ? 'link' : 'button';
    const control = screen.getByRole(role, {name: LONG_LABEL}).element();
    const label = control.firstElementChild;
    expect(control.getBoundingClientRect().width).toBeLessThanOrEqual(NARROW_WIDTH);
    expect(control.getBoundingClientRect().height).toBe(HEIGHTS.sm.fine);
    expect(label?.textContent).toBe(LONG_LABEL);
    expect(label === null ? undefined : getComputedStyle(label).textOverflow).toBe('ellipsis');
    expect(label === null ? 0 : label.scrollWidth).toBeGreaterThan(label?.clientWidth ?? 0);
  }
);

test.each(READER_MODES)(
  'in %s, a disabled primary gives up its accent for the disabled secondary look, through every button',
  async mode => {
    await emulateReaderMode(mode);
    const screen = await render(
      <>
        <Button variant="primary">Enabled</Button>
        <Button variant="secondary" isDisabled>
          Secondary
        </Button>
        <Button variant="primary" isDisabled>
          Button
        </Button>
        <Button variant="primary" tone="danger" isDisabled>
          Danger
        </Button>
        <IconButton variant="primary" glyph={checkGlyph} label="Icon" isDisabled />
        <ButtonLink variant="primary" href="#link" isDisabled>
          Link
        </ButtonLink>
        <NativeButton variant="primary" isDisabled onPress={() => undefined}>
          Native
        </NativeButton>
        <Button variant="primary" isPending>
          Pending
        </Button>
      </>
    );
    const readFill = (name: string): string => {
      const control =
        screen.container.querySelector(`[aria-label="${name}"]`) ?? screen.getByText(name).element();
      const element = control.closest('button, a') ?? control;
      return getComputedStyle(element).backgroundColor;
    };
    const accent = readFill('Enabled');
    const disabledLook = readFill('Secondary');
    for (const name of ['Button', 'Danger', 'Icon', 'Link', 'Native']) {
      expect.soft(readFill(name), name).toBe(disabledLook);
      expect.soft(readFill(name), name).not.toBe(accent);
    }
    // A pending primary is working, not unavailable, so it keeps its accent.
    expect(readFill('Pending')).toBe(accent);
  }
);

test.each(['Button', 'NativeButton', 'ButtonLink'] as const)(
  'a %s that truncates gives way to a neighbor in its row, rather than running over it',
  async component => {
    const screen = await render(
      <div style={{display: 'flex', width: `${SHARED_ROW_WIDTH}px`}}>
        <span style={{flex: 'none', width: `${NEIGHBOR_WIDTH}px`}}>Typerion</span>
        {renderTruncating(component)}
      </div>
    );
    const role = component === 'ButtonLink' ? 'link' : 'button';
    const control = screen.getByRole(role, {name: LONG_LABEL}).element();
    const label = control.firstElementChild;
    const row = control.parentElement?.getBoundingClientRect();

    expect(control.getBoundingClientRect().width).toBeLessThanOrEqual(SHARED_ROW_WIDTH - NEIGHBOR_WIDTH);
    expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(row?.right ?? 0);
    expect(label === null ? 0 : label.scrollWidth).toBeGreaterThan(label?.clientWidth ?? 0);
  }
);

test('an expanded disclosure looks like a collapsed one, since it opens nothing over it', async () => {
  const screen = await render(
    <>
      <Button aria-expanded aria-controls="details">
        Shown
      </Button>
      <Button aria-expanded={false} aria-controls="details">
        Hidden
      </Button>
      <NativeButton aria-expanded aria-controls="details" onPress={() => undefined}>
        Native shown
      </NativeButton>
      <NativeButton aria-expanded={false} aria-controls="details" onPress={() => undefined}>
        Native hidden
      </NativeButton>
    </>
  );
  await moveMouse({x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX});
  const readLook = (name: string): string =>
    getComputedStyle(screen.getByRole('button', {name, exact: true}).element()).backgroundImage;

  expect(readLook('Shown')).toBe(readLook('Hidden'));
  expect(readLook('Native shown')).toBe(readLook('Native hidden'));
});

test('an insert button turns its text and edge to the accent while hovered, and goes solid while its menu is open', async ({
  skip
}) => {
  skipWithoutHover(skip);
  const screen = await render(
    <>
      <ExpandedButton variant="insert" />
      <Button variant="primary">Accent</Button>
    </>
  );
  const trigger = screen.getByRole('button', {name: 'Actions'}).element();
  const accent = getComputedStyle(screen.getByRole('button', {name: 'Accent'}).element()).backgroundColor;
  const away = {x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX};
  await moveMouse(away);

  expect(readEdge(trigger)).toMatchObject({borderStyle: 'dashed'});
  expect(readEdge(trigger).color).not.toBe(accent);
  await hoverMouse(trigger);
  await expect
    .poll(() => readEdge(trigger))
    .toEqual({color: accent, borderColor: accent, borderStyle: 'dashed'});
  await userEvent.click(trigger);
  await moveMouse(away);
  await expect
    .poll(() => readEdge(trigger))
    .toEqual({color: accent, borderColor: accent, borderStyle: 'solid'});
});

test('an unavailable insert button takes the one unavailable look', async () => {
  const screen = await render(
    <>
      <Button variant="insert" isDisabled>
        Insert
      </Button>
      <Button variant="secondary" isDisabled>
        Secondary
      </Button>
    </>
  );
  const readOpacity = (name: string): string =>
    getComputedStyle(screen.getByRole('button', {name}).element()).opacity;

  expect(readOpacity('Insert')).toBe(readOpacity('Secondary'));
});

for (const pointer of ['mouse', 'touch'] as const) {
  for (const variant of ['primary', 'secondary', 'quiet'] as const) {
    test(`an expanded ${variant} button keeps its pressed feedback after a ${pointer} opens its overlay`, async () => {
      const screen = await render(<ExpandedButton variant={variant} />);

      await expectOverlayFeedback({
        trigger: screen.getByRole('button', {name: 'Actions'}),
        overlay: screen.getByRole('dialog', {name: 'Actions'}),
        property: 'backgroundImage',
        pointer,
        treatment: 'pressed'
      });
    });
  }
}

/*
 * Helpers.
 */

function readHeights(buttons: readonly Element[]): number[] {
  return buttons.map(button => button.getBoundingClientRect().height);
}

function readSides(button: Element): number[] {
  const box = button.getBoundingClientRect();
  return [box.width, box.height];
}

function renderTruncating(component: 'Button' | 'NativeButton' | 'ButtonLink') {
  if (component === 'NativeButton') {
    return (
      <NativeButton size="sm" labelOverflow="truncates" onPress={() => undefined}>
        {LONG_LABEL}
      </NativeButton>
    );
  }
  if (component === 'ButtonLink') {
    return (
      <ButtonLink size="sm" labelOverflow="truncates" href="#long">
        {LONG_LABEL}
      </ButtonLink>
    );
  }
  return (
    <Button size="sm" labelOverflow="truncates">
      {LONG_LABEL}
    </Button>
  );
}

function ExpandedButton({variant}: Pick<ButtonProps, 'variant'>) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={triggerRef}
        variant={variant}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onPress={() => setIsOpen(true)}
      >
        Actions
      </Button>
      <Popover label="Actions" isOpen={isOpen} onOpenChange={setIsOpen} triggerRef={triggerRef}>
        <Button onPress={() => setIsOpen(false)}>Done</Button>
      </Popover>
    </>
  );
}

/** What an insert button changes as it acts: its text, its edge's color and its edge's line. */
function readEdge(element: Element) {
  const style = getComputedStyle(element);
  return {color: style.color, borderColor: style.borderTopColor, borderStyle: style.borderTopStyle};
}

/**
 * Skips a test that hovers where the page has no hovering pointer: on Linux headless Chromium, a page
 * that has emulated touch, in this file or an earlier one, never reports one again.
 */
function skipWithoutHover(skip: (condition: boolean, note: string) => void): void {
  skip(!matchMedia('(hover: hover)').matches, 'no hovering pointer since a touch emulation');
}
