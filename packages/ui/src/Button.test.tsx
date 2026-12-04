import '#/index.css';
import axe from 'axe-core';
import {afterEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

import {ExpandedButton} from '#/button.fixture.tsx';
import {Button} from '#/Button.tsx';
import {ButtonLink} from '#/ButtonLink.tsx';
import {Chip} from '#/Chip.tsx';
import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {IconButton} from '#/IconButton.tsx';
import {emulateReaderMode, READER_MODES} from '#/media.fixture.ts';
import {NativeButton} from '#/NativeButton.tsx';
import {expectOverlayFeedback, readControlFeedback} from '#/overlayFeedback.fixture.ts';
import {computePointAlong, hoverMouse, moveMouse, pressMouse, releaseMouse} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** Each size's one-line height on a fine pointer, in CSS pixels. */
const HEIGHTS = {sm: 28, md: 32} as const;

/** Narrower than the long label below, so it wraps. */
const NARROW_WIDTH = 120;

const LONG_LABEL = 'Import PLACES from cell:a-cell-whose-name-is-long';

/** A row too narrow for the long label beside a neighbor that keeps its width, as a wordmark does. */
const SHARED_ROW_WIDTH = 240;

const NEIGHBOR_WIDTH = 96;

const LONGEST_WORD = 'notebooks';

const WORDS_LABEL = `Open ${LONGEST_WORD} here`;

const VIEWPORT_INSET_PX = 1;

/*
 * Tests.
 */

test.each(
  READER_MODES.flatMap(mode => (['Button', 'NativeButton'] as const).map(component => ({mode, component})))
)('$component states remain separate and accessible in $mode', async ({mode, component}) => {
  await emulateReaderMode(mode);
  const Control = component === 'Button' ? Button : NativeButton;
  for (const {variant, tone} of [
    {variant: 'primary', tone: 'default'},
    {variant: 'primary', tone: 'danger'},
    {variant: 'quiet', tone: 'default'},
    {variant: 'quiet', tone: 'danger'}
  ] as const) {
    const draw = (state: 'active' | 'rest') => (
      <Control variant={variant} tone={tone} aria-pressed={state === 'active'} onPress={() => undefined}>
        Publish
      </Control>
    );
    const screen = await render(draw('rest'));
    const button = screen.getByRole('button', {name: 'Publish'}).element();
    const read = () => readControlFeedback(button, 'fill-and-outline');
    const away = {x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX};
    await moveMouse(away);
    const rest = read();
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await hoverMouse(button);
    await expect.poll(read).not.toBe(rest);
    const hover = read();
    expect((await axe.run(screen.container)).violations).toEqual([]);
    if (mode === 'forced colors' && variant === 'primary') {
      const style = getComputedStyle(button);
      expect(style.outlineColor).not.toBe(style.backgroundColor);
    }
    await screen.rerender(draw('active'));
    await moveMouse(away);
    const active = read();
    expect([rest, hover]).not.toContain(active);
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await hoverMouse(button);
    await expect.poll(read).not.toBe(active);
    const activeHover = read();
    expect([rest, hover]).not.toContain(activeHover);
    expect((await axe.run(screen.container)).violations).toEqual([]);
    const point = computePointAlong(button, 1 / 2);
    await pressMouse(point);
    try {
      expect(button.matches(':active')).toBe(true);
      expect([rest, hover, active, activeHover]).not.toContain(read());
      expect((await axe.run(screen.container)).violations).toEqual([]);
    } finally {
      await releaseMouse(point);
    }
    await expect.poll(read).toBe(activeHover);
    await screen.unmount();
  }
});
afterEach(async () => {
  await emulateReaderMode('light');
});

test.each(READER_MODES)(
  'accent glyphs keep neutral labels and yield to disabled and pending states in %s',
  async mode => {
    await emulateReaderMode(mode);
    const draw = (state: 'ready' | 'disabled' | 'pending') => (
      <>
        <Button glyphTone="accent" isDisabled={state === 'disabled'} isPending={state === 'pending'}>
          <Icon glyph={checkGlyph} />
          Run
        </Button>
        <IconButton
          glyphTone="accent"
          glyph={checkGlyph}
          label="Run all"
          isDisabled={state === 'disabled'}
          isPending={state === 'pending'}
        />
        <Button>Neutral</Button>
      </>
    );
    const screen = await render(draw('ready'));
    const buttons = [
      screen.getByRole('button', {name: 'Run', exact: true}).element(),
      screen.getByRole('button', {name: 'Run all', exact: true}).element()
    ];
    const neutral = screen.getByRole('button', {name: 'Neutral'}).element();
    for (const button of buttons) {
      expect(getComputedStyle(button).color).toBe(getComputedStyle(neutral).color);
      expect(getComputedStyle(button).backgroundColor).toBe(getComputedStyle(neutral).backgroundColor);
      if (mode === 'forced colors') {
        expect(getComputedStyle(button.querySelector('svg')!).color).toBe(getComputedStyle(button).color);
      } else {
        expect(getComputedStyle(button.querySelector('svg')!).color).not.toBe(getComputedStyle(button).color);
      }
    }
    for (const state of ['disabled', 'pending'] as const) {
      await screen.rerender(draw(state));
      for (const button of buttons) {
        expect(getComputedStyle(button.querySelector('svg')!).color).toBe(getComputedStyle(button).color);
      }
    }
  }
);

test.each(['Button', 'NativeButton'] as const)(
  '%s keeps text words unfilled during a physical press',
  async component => {
    const Control = component === 'Button' ? Button : NativeButton;
    const screen = await render(
      <Control variant="text" onPress={() => undefined}>
        More
      </Control>
    );
    const button = screen.getByRole('button', {name: 'More'}).element();
    const point = computePointAlong(button, 1 / 2);
    await pressMouse(point);
    try {
      expect(button.matches(':active')).toBe(true);
      expect(getComputedStyle(button).backgroundImage).toBe('none');
    } finally {
      await releaseMouse(point);
    }
  }
);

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

test.each(
  (['sm', 'md'] as const).flatMap(size =>
    (['icon and label', 'icon only', 'label only'] as const).map(kind => ({size, kind}))
  )
)('a pending $size $kind button keeps its label, icon slot, size and focus', async ({size, kind}) => {
  const onPress = vi.fn();
  const draw = (state: 'ready' | 'pending') =>
    kind === 'icon only' ? (
      <IconButton
        size={size}
        glyph={checkGlyph}
        label="Publish"
        isPending={state === 'pending'}
        onPress={onPress}
      />
    ) : (
      <Button size={size} isPending={state === 'pending'} onPress={onPress}>
        {kind === 'icon and label' && <Icon glyph={checkGlyph} size="label" />}
        <span>Publish</span>
      </Button>
    );
  const screen = await render(draw('ready'));
  await document.fonts.ready;
  const control = screen.getByRole('button', {name: 'Publish', exact: true}).element() as HTMLButtonElement;
  control.focus();
  const before = readSides(control);
  const icon = control.querySelector('svg');
  const iconBox = icon?.getBoundingClientRect().toJSON();
  const label = kind === 'icon only' ? undefined : screen.getByText('Publish', {exact: true}).element();
  const labelBox = label?.getBoundingClientRect().toJSON();
  await userEvent.keyboard('{Enter}');
  expect(onPress).toHaveBeenCalledTimes(1);
  await screen.rerender(draw('pending'));
  expect(readSides(control)).toEqual(before);
  await expect.element(control).toHaveFocus();
  await expect.element(control).toHaveAccessibleName('Publish');
  await expect.element(control).toHaveAttribute('aria-disabled', 'true');
  await expect.element(control).toHaveAttribute('aria-busy', 'true');
  await userEvent.keyboard('{Enter} ');
  control.click();
  expect(onPress).toHaveBeenCalledTimes(1);
  if (icon !== null) {
    expect(icon.getBoundingClientRect().toJSON()).toEqual(iconBox);
    const progress = icon.querySelector('[data-button-progress]')!;
    await expect.poll(() => getComputedStyle(progress).opacity).toBe('1');
    expect(getComputedStyle(progress.previousElementSibling!).opacity).toBe('0');
    // A rotated group's rectangular bounds include empty corners, so measure the visible strokes.
    const slot = icon.getBoundingClientRect();
    for (const stroke of progress.querySelectorAll('path')) {
      const ink = stroke.getBoundingClientRect();
      expect(ink.left).toBeGreaterThanOrEqual(slot.left);
      expect(ink.top).toBeGreaterThanOrEqual(slot.top);
      expect(ink.right).toBeLessThanOrEqual(slot.right);
      expect(ink.bottom).toBeLessThanOrEqual(slot.bottom);
    }
  } else {
    expect(control.querySelector('[data-button-progress]')).toBeNull();
  }
  if (label !== undefined) {
    await expect.element(label).toBeVisible();
    expect(label.getBoundingClientRect().toJSON()).toEqual(labelBox);
    expect(getComputedStyle(label).opacity).toBe('1');
  }
  expect((await axe.run(screen.container)).violations).toEqual([]);
  await screen.rerender(draw('ready'));
  expect(readSides(control)).toEqual(before);
  expect(control.querySelector('[data-button-progress]')).toBeNull();
  await userEvent.keyboard('{Enter}');
  expect(onPress).toHaveBeenCalledTimes(2);
});

test('a pending icon stays still under reduced motion', async () => {
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [{name: 'prefers-reduced-motion', value: 'reduce'}]
  });
  onTestFinished(async () => {
    await cdp().send('Emulation.setEmulatedMedia', {features: []});
  });
  const screen = await render(<IconButton glyph={checkGlyph} label="Publish" isPending />);
  const progress = screen.container.querySelector('[data-button-progress]')!;
  await expect.poll(() => getComputedStyle(progress).opacity).toBe('1');
  expect(getComputedStyle(progress).transform).toBe('none');
});

test('in forced colors, a button distinguishes hover feedback from keyboard focus', async () => {
  await emulateReaderMode('forced colors');
  const screen = await render(<Button>Save</Button>);
  const button = screen.getByRole('button', {name: 'Save'}).element();
  const away = {x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX};
  // A preceding test can leave the pointer over the newly mounted button.
  await moveMouse(away);
  expect(getComputedStyle(button).outlineStyle).toBe('none');

  await hoverMouse(button);
  await expect.poll(() => getComputedStyle(button).outlineStyle).toBe('dotted');
  await expect.element(button).not.toHaveFocus();
  await moveMouse(away);
  await expect.poll(() => getComputedStyle(button).outlineStyle).toBe('none');

  await userEvent.keyboard('{Tab}');
  await expect.element(button).toHaveFocus();

  expect(getComputedStyle(button).outlineStyle).toBe('solid');
});

test.each(['sm', 'md'] as const)(
  'on a fine pointer a one-line %s button keeps its height, with an icon or without',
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
    expect(readHeights(buttons)).toEqual([HEIGHTS[size], HEIGHTS[size]]);
  }
);

test.each(['sm', 'md'] as const)(
  'on a fine pointer a %s icon button is as wide as it is tall',
  async size => {
    const screen = await render(<IconButton size={size} glyph={checkGlyph} label="Done" />);
    const button = screen.getByRole('button', {name: 'Done'}).element();
    expect(readSides(button)).toEqual([HEIGHTS[size], HEIGHTS[size]]);
  }
);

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
  expect(box.height).toBeGreaterThan(HEIGHTS.sm);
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
    const label = screen.getByText(LONG_LABEL, {exact: true}).element();
    expect(control.getBoundingClientRect().width).toBeLessThanOrEqual(NARROW_WIDTH);
    expect(control.getBoundingClientRect().height).toBe(HEIGHTS.sm);
    expect(getComputedStyle(label).textOverflow).toBe('ellipsis');
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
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
    const label = screen.getByText(LONG_LABEL, {exact: true}).element();
    const row = control.parentElement?.getBoundingClientRect();

    expect(control.getBoundingClientRect().width).toBeLessThanOrEqual(SHARED_ROW_WIDTH - NEIGHBOR_WIDTH);
    expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(row?.right ?? 0);
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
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
  for (const [shown, hidden] of [
    ['Shown', 'Hidden'],
    ['Native shown', 'Native hidden']
  ] as const) {
    await hoverMouse(screen.getByRole('button', {name: shown, exact: true}).element());
    const expandedHover = readLook(shown);
    await hoverMouse(screen.getByRole('button', {name: hidden, exact: true}).element());
    expect(readLook(hidden)).toBe(expandedHover);
  }
});

test('an insert button turns its text and edge to the accent while hovered, and goes solid while its menu is open', async () => {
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

test('a chip button draws as a chip does, in light and dark', async () => {
  onTestFinished(() => document.documentElement.classList.remove('dark'));
  // In a row, as a header sets them, where a chip is a box of its own rather than a run of text.
  const screen = await render(
    <div style={{display: 'flex', alignItems: 'flex-start'}}>
      <Chip>No exports</Chip>
      <Button variant="chip" size="sm">
        Opens
      </Button>
    </div>
  );
  const chip = screen.getByText('No exports').element();
  const button = screen.getByRole('button', {name: 'Opens'}).element();
  await moveMouse({x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX});

  for (const scheme of ['light', 'dark'] as const) {
    document.documentElement.classList.toggle('dark', scheme === 'dark');
    expect(readChipLook(button)).toEqual(readChipLook(chip));
  }
});

test('a chip button darkens its text under a hovering pointer', async () => {
  const screen = await render(
    <Button variant="chip" size="sm">
      Opens
    </Button>
  );
  const button = screen.getByRole('button', {name: 'Opens'}).element();
  await moveMouse({x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX});
  const rest = getComputedStyle(button).color;

  await hoverMouse(button);

  await expect.poll(() => getComputedStyle(button).color).not.toBe(rest);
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

for (const variant of ['primary', 'secondary', 'quiet'] as const) {
  test(`an expanded ${variant} button keeps its pressed feedback after a mouse opens its overlay`, async () => {
    const screen = await render(<ExpandedButton variant={variant} />);

    await expectOverlayFeedback({
      trigger: screen.getByRole('button', {name: 'Actions'}),
      overlay: screen.getByRole('dialog', {name: 'Actions'}),
      pointer: 'mouse',
      treatment: 'pressed'
    });
  });
}

for (const mode of READER_MODES) {
  for (const variant of ['quiet', 'primary'] as const) {
    test.each([
      {component: 'Button', signal: 'pressed'},
      {component: 'NativeButton', signal: 'pressed'},
      {component: 'Button', signal: 'expanded'},
      {component: 'NativeButton', signal: 'expanded'}
    ] as const)(
      `$component deepens a ${variant} panel's active $signal feedback on hover in ${mode}`,
      async ({component, signal}) => {
        await emulateReaderMode(mode);
        const draw = (state: 'open' | 'closed') => {
          const isOpen = state === 'open';
          const attributes = {
            'aria-pressed': signal === 'pressed' ? isOpen : undefined,
            'aria-expanded': signal === 'expanded' ? isOpen : undefined,
            'aria-haspopup': signal === 'expanded' ? ('dialog' as const) : undefined
          };
          return component === 'Button' ? (
            <Button variant={variant} {...attributes}>
              Panel
            </Button>
          ) : (
            <NativeButton variant={variant} {...attributes} onPress={() => undefined}>
              Panel
            </NativeButton>
          );
        };
        const screen = await render(draw('closed'));
        const trigger = screen.getByRole('button', {name: 'Panel', exact: true});
        const away = {x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX};
        await moveMouse(away);
        const closed = readControlFeedback(trigger.element(), 'fill-and-outline');
        await screen.rerender(draw('open'));
        const pressed = readControlFeedback(trigger.element(), 'fill-and-outline');
        expect(pressed).not.toBe(closed);
        await hoverMouse(trigger.element());
        await expect.poll(() => readControlFeedback(trigger.element(), 'fill-and-outline')).not.toBe(pressed);
        expect(readControlFeedback(trigger.element(), 'fill-and-outline')).not.toBe(closed);
        await moveMouse(away);
        expect(readControlFeedback(trigger.element(), 'fill-and-outline')).toBe(pressed);
        await screen.rerender(draw('closed'));
        expect(readControlFeedback(trigger.element(), 'fill-and-outline')).toBe(closed);
      }
    );
  }
}

test('an Aria toggle ignores native hover without an Aria hover mark', async () => {
  const screen = await render(
    <Button id="aria-only-hover-control" aria-pressed>
      Panel
    </Button>
  );
  const trigger = screen.getByRole('button', {name: 'Panel', exact: true});
  await moveMouse({x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX});
  const before = readControlFeedback(trigger.element(), 'fill-and-outline');
  const session = cdp();
  await session.send('DOM.enable');
  const {nodes} = await session.send('DOM.getFlattenedDocument', {depth: -1, pierce: true});
  const buttonNode = nodes.find(node => node.attributes?.includes('aria-only-hover-control'));
  if (buttonNode === undefined) {
    throw new Error('The toggle is missing from the browser DOM.');
  }
  await session.send('CSS.enable');
  await session.send('CSS.forcePseudoState', {nodeId: buttonNode.nodeId, forcedPseudoClasses: ['hover']});
  try {
    expect(trigger.element().matches(':hover')).toBe(true);
    expect(trigger.element().hasAttribute('data-hovered')).toBe(false);
    expect(readControlFeedback(trigger.element(), 'fill-and-outline')).toBe(before);
  } finally {
    await session.send('CSS.forcePseudoState', {nodeId: buttonNode.nodeId, forcedPseudoClasses: []});
  }
});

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

/** What an insert button changes as it acts: its text, its edge's color and its edge's line. */
function readEdge(element: Element) {
  const style = getComputedStyle(element);
  return {color: style.color, borderColor: style.borderTopColor, borderStyle: style.borderTopStyle};
}

/** What a reader sees of a chip: its box and its colors. */
function readChipLook(element: Element) {
  const style = getComputedStyle(element);
  return {
    height: element.getBoundingClientRect().height,
    padding: style.padding,
    borderRadius: style.borderRadius,
    borderWidth: style.borderTopWidth,
    color: style.color,
    background: style.backgroundColor,
    font: `${style.fontSize} ${style.fontWeight} ${style.lineHeight}`
  };
}
