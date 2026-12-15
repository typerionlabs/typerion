import '#/index.css';
import axe from 'axe-core';
import {useLayoutEffect, useRef, useState} from 'react';
import {Sheet as AriaSheet, SheetContent, SheetOverlay} from 'react-aria-components';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {pressMouse, releaseMouse} from '#/pointer.fixture.ts';
import {checkIsFlush, checkIsHalfIn, pushOffScreen} from '#/sheet.fixture.ts';
import {Sheet} from '#/Sheet.tsx';
import type {SheetProps} from '#/Sheet.tsx';
import {useIsSidePanelSheet} from '#/SidePanel.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Side = SheetProps['side'];

/** When a router puts a closing sheet's track back at rest. */
type PutBackMoment = 'first step' | 'start';

/*
 * Constants.
 */

const PHONE = {width: 390, height: 844};
const WIDE = {width: 1400, height: 800};

/** How far in from the window's far corner a press lands, past a drawer's width. */
const CORNER_INSET_PX = 8;

/*
 * Tests.
 */

test('a sheet shows immediate keyboard focus without a tooltip, and Escape gives focus back', async () => {
  const onEntered = vi.fn();
  const screen = await render(<DrawerDemo onEntered={onEntered} />);

  await userEvent.keyboard('{Tab}{Enter}');
  const dialog = screen.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(dialog).toHaveAccessibleName('Your notebooks');
  const close = screen.getByRole('button', {name: 'Close notebooks'});
  await expect.element(close).toHaveFocus();
  expect(getComputedStyle(close.element()).outlineStyle).toBe('solid');
  expect(Number.parseFloat(getComputedStyle(close.element()).outlineWidth)).toBeGreaterThan(0);
  await expect.element(close).toHaveAccessibleName('Close notebooks');
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  expect((await axe.run(dialog.element())).violations).toEqual([]);
  await vi.waitFor(() => expect(onEntered).toHaveBeenCalledOnce());
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'New notebook'})).toHaveFocus();
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(close).toHaveFocus();
  await expect.element(screen.getByText('Close notebooks', {exact: true})).toBeVisible();
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Notebooks'})).toHaveFocus();
  expect(getComputedStyle(screen.getByRole('button', {name: 'Notebooks'}).element()).outlineStyle).toBe(
    'solid'
  );
});

test('a sheet without available controls keeps visible focus on its named container', async () => {
  await userEvent.keyboard('{Tab}');
  const screen = await render(
    <Sheet side="start" isOpen onOpenChange={() => undefined} label={{text: 'Details'}}>
      <Button isDisabled>Unavailable</Button>
    </Sheet>
  );
  const dialog = screen.getByRole('dialog', {name: 'Details'});
  await expect.element(dialog).toHaveFocus();
  expect(getComputedStyle(dialog.element()).outlineStyle).toBe('solid');
  expect(Number.parseFloat(getComputedStyle(dialog.element()).outlineWidth)).toBeGreaterThan(0);
});

test('a sheet says once it has slid in, flush with its edge', async () => {
  const onEntered = vi.fn();
  const screen = await render(<DrawerDemo onEntered={onEntered} />);

  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));

  await vi.waitFor(() => expect(onEntered).toHaveBeenCalledOnce());
  const box = screen.getByRole('dialog').element().getBoundingClientRect();
  expect(Math.abs(box.left)).toBeLessThan(1);
});

test('a tap that starts while the sheet slides in reaches the control it ends on', async () => {
  const screen = await render(<DrawerDemo onEntered={undefined} />);
  const opener = screen.getByRole('button', {name: 'Notebooks'});
  await userEvent.click(opener);
  const close = screen.getByRole('button', {name: 'Close notebooks'});
  await vi.waitFor(() => expect(checkIsFlush(screen.getByRole('dialog').element())).toBe(true));
  const rest = close.element().getBoundingClientRect();
  const finger = [{x: rest.left + rest.width / 2, y: rest.top + rest.height / 2}];
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();

  await userEvent.click(opener);
  // The finger lands where the button will rest while the sheet's edge is still short of it, and lifts
  // once the sheet has slid in under it.
  await vi.waitFor(() => expect(checkIsHalfIn(screen.getByRole('dialog').element())).toBe(true), {
    interval: 2
  });
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: finger});
  await vi.waitFor(() => expect(checkIsFlush(screen.getByRole('dialog').element())).toBe(true), {
    interval: 2
  });
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

test.each(['no-preference', 'reduce'] as const)(
  'a close reports removal once per opening with motion preference %s',
  async preference => {
    await cdp().send('Emulation.setEmulatedMedia', {
      features: [{name: 'prefers-reduced-motion', value: preference}]
    });
    onTestFinished(async () => {
      await cdp().send('Emulation.setEmulatedMedia', {features: []});
    });
    let content: Element | undefined;
    const connectedAtExit: (boolean | undefined)[] = [];
    const screen = await render(
      <DrawerDemo
        onEntered={undefined}
        onExited={() => {
          connectedAtExit.push(content?.isConnected);
        }}
      />
    );

    for (const expected of [[false], [false, false]]) {
      await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
      const dialog = screen.getByRole('dialog', {name: 'Your notebooks'});
      content = dialog.element();
      await userEvent.keyboard('{Escape}');
      await expect.element(dialog).not.toBeInTheDocument();
      expect(connectedAtExit).toEqual(expected);
    }
  }
);

test('unmounting an open sheet does not report a close', async () => {
  const onExited = vi.fn();
  const screen = await render(<DrawerDemo onEntered={undefined} onExited={onExited} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toBeVisible();

  await screen.unmount();

  expect(onExited).not.toHaveBeenCalled();
});

test('a closing sheet cannot take focus back from a source that has resumed typing', async () => {
  const onEntered = vi.fn();
  function Surface({isOpen}: {isOpen: boolean}) {
    return (
      <>
        <textarea aria-label="Source" />
        <Sheet
          side="end"
          isOpen={isOpen}
          onOpenChange={() => undefined}
          label={{text: 'Tools'}}
          onEntered={onEntered}
        >
          <Button>Close tools</Button>
        </Sheet>
      </>
    );
  }
  const screen = await render(<Surface isOpen />);
  await vi.waitFor(() => expect(onEntered).toHaveBeenCalledOnce());
  const content = screen.getByRole('dialog', {name: 'Tools'}).element() as HTMLElement;
  const track = content.closest('[data-sheet-scroll]');
  if (track === null) {
    throw new Error('The sheet has no scroll track.');
  }
  // Keep the native exit pending while a late dialog autofocus reaches the retained content.
  const holdExit = (event: Event): void => event.stopImmediatePropagation();
  track.addEventListener('scrollend', holdExit, {capture: true});
  onTestFinished(() => {
    track.removeEventListener('scrollend', holdExit, {capture: true});
    track.dispatchEvent(new Event('scrollend'));
  });
  await screen.rerender(<Surface isOpen={false} />);
  expect(content.isConnected).toBe(true);
  const source = screen.getByRole('textbox', {name: 'Source'});
  await userEvent.click(source);
  await userEvent.keyboard('after');
  content.focus();
  await userEvent.keyboard(' replacement');
  await expect.element(source).toHaveValue('after replacement');
  await expect.element(source).toHaveFocus();
});

test('widening an open responsive sheet does not report a close', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(async () => {
    await page.viewport(previous.width, previous.height);
  });
  await page.viewport(PHONE.width, PHONE.height);
  const onExited = vi.fn();
  const screen = await render(<ResponsiveDrawerDemo onExited={onExited} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toBeVisible();

  await page.viewport(WIDE.width, WIDE.height);
  await expect.element(screen.getByText('Panel beside the page')).toBeInTheDocument();
  await screen.rerender(<ResponsiveDrawerDemo onExited={onExited} />);

  expect(onExited).not.toHaveBeenCalled();
});

test('scrolling a control into view during entry keeps the sheet open', async () => {
  const screen = await render(<DrawerDemo onEntered={undefined} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  const dialog = screen.getByRole('dialog', {name: 'Your notebooks'});
  const sheetContent = dialog.element();
  await vi.waitFor(() => expect(checkIsHalfIn(sheetContent)).toBe(true), {interval: 2});
  const close = screen.getByRole('button', {name: 'Close notebooks'});

  close.element().scrollIntoView({block: 'nearest', inline: 'nearest'});

  await vi.waitFor(() => {
    expect(sheetContent.isConnected).toBe(true);
    expect(checkIsFlush(sheetContent)).toBe(true);
    expect(sheetContent.getBoundingClientRect().width).toBeGreaterThan(0);
  });
  await userEvent.click(close);
  await expect.element(dialog).not.toBeInTheDocument();
});

for (const side of ['start', 'end'] as const) {
  test(`a ${side} sheet pushed off screen mid-slide by no reader's gesture slides in and stays open`, async () => {
    const onExited = vi.fn();
    const screen = await render(<DrawerDemo side={side} onEntered={undefined} onExited={onExited} />);
    await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
    const dialog = screen.getByRole('dialog', {name: 'Your notebooks'});
    const sheetContent = dialog.element();
    await vi.waitFor(() => expect(checkIsHalfIn(sheetContent, side)).toBe(true), {interval: 2});

    pushOffScreen(sheetContent);

    await vi.waitFor(() => {
      expect(sheetContent.isConnected).toBe(true);
      expect(checkIsFlush(sheetContent, side)).toBe(true);
    });
    expect(sheetContent.contains(document.activeElement)).toBe(true);
    expect(onExited).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
    expect(onExited).toHaveBeenCalledOnce();
  });
}

// A router that restores scroll offsets, such as TanStack Router's, writes the track's last offset as the
// sheet mounts, which can be out of sight just as React Aria's slide starts.
test('a sheet put back out of sight as its slide starts, before any of it showed, slides in', async () => {
  const onEntered = vi.fn();
  const screen = await render(
    <Sheet side="end" isOpen onOpenChange={() => undefined} label={{text: 'Tools'}} onEntered={onEntered}>
      <PutBackOnFirstScroll />
    </Sheet>
  );
  const sheetContent = screen.getByRole('dialog', {name: 'Tools'}).element();

  await vi.waitFor(() => expect(onEntered).toHaveBeenCalledOnce());
  expect(checkIsFlush(sheetContent, 'end')).toBe(true);
});

test('a slide the browser stops short, sending no scrollend, carries on to the edge', async () => {
  const onEntered = vi.fn();
  const screen = await render(
    <Sheet side="end" isOpen onOpenChange={() => undefined} label={{text: 'Tools'}} onEntered={onEntered}>
      <StopSlideShort />
    </Sheet>
  );
  const sheetContent = screen.getByRole('dialog', {name: 'Tools'}).element();

  await vi.waitFor(() => expect(onEntered).toHaveBeenCalledOnce());
  expect(checkIsFlush(sheetContent, 'end')).toBe(true);
});

// A router that restores scroll offsets carries the track's open offset to the page a sheet's link leads
// to, and writes it back as the sheet slides off.
for (const [side, when] of [
  ['start', 'first step'],
  ['end', 'first step'],
  ['start', 'start']
] as const) {
  test(`a closing ${side} sheet put back at rest at its slide's ${when} still leaves`, async () => {
    const onExited = vi.fn();
    const screen = await render(<DrawerDemo side={side} onEntered={undefined} onExited={onExited} />);
    await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
    const dialog = screen.getByRole('dialog', {name: 'Your notebooks'});
    const sheetContent = dialog.element();
    await vi.waitFor(() => expect(checkIsFlush(sheetContent, side)).toBe(true));
    putBackAtRest(sheetContent, when);

    await userEvent.keyboard('{Escape}');

    await expect.element(dialog).not.toBeInTheDocument();
    expect(onExited).toHaveBeenCalledOnce();
  });
}

test('an ordinary opening slides the sheet in over several frames, not at once', async () => {
  const screen = await render(<DrawerDemo onEntered={undefined} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  const sheetContent = screen.getByRole('dialog', {name: 'Your notebooks'}).element();

  await vi.waitFor(() => expect(checkIsHalfIn(sheetContent)).toBe(true), {interval: 2});
  await vi.waitFor(() => expect(checkIsFlush(sheetContent)).toBe(true));
});

test('under reduced motion a sheet opens flush, and one pushed off screen comes back to rest', async () => {
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [{name: 'prefers-reduced-motion', value: 'reduce'}]
  });
  onTestFinished(async () => {
    await cdp().send('Emulation.setEmulatedMedia', {features: []});
  });
  const onExited = vi.fn();
  const screen = await render(<DrawerDemo onEntered={undefined} onExited={onExited} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  const dialog = screen.getByRole('dialog', {name: 'Your notebooks'});
  const sheetContent = dialog.element();
  await vi.waitFor(() => expect(checkIsFlush(sheetContent)).toBe(true));

  pushOffScreen(sheetContent);

  await vi.waitFor(() => expect(checkIsFlush(sheetContent)).toBe(true));
  expect(onExited).not.toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  await expect.element(dialog).not.toBeInTheDocument();
  expect(onExited).toHaveBeenCalledOnce();
});

test('a press outside a sheet still sliding in closes it, and reports the close once', async () => {
  const onExited = vi.fn();
  const screen = await render(<DrawerDemo onEntered={undefined} onExited={onExited} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  const dialog = screen.getByRole('dialog', {name: 'Your notebooks'});
  await vi.waitFor(() => expect(checkIsHalfIn(dialog.element())).toBe(true), {interval: 2});

  const outside = {x: window.innerWidth - CORNER_INSET_PX, y: window.innerHeight - CORNER_INSET_PX};
  await pressMouse(outside);
  await releaseMouse(outside);

  await expect.element(dialog).not.toBeInTheDocument();
  expect(onExited).toHaveBeenCalledOnce();
});

// The guard drops a close only when the slide-off event is in by the next microtask, so this pins the
// order read from `react-aria-components` 1.22.1. An upgrade that moves the event later fails here.
test("React Aria asks to close a sheet that slid off, then says so, before the task's microtasks run", async () => {
  const heard: string[] = [];
  const screen = await render(
    <SheetOverlay
      isOpen
      onOpenChange={() => {
        heard.push('close');
        queueMicrotask(() => heard.push('microtask'));
      }}
      position="left"
      swipeDirection="left"
    >
      <AriaSheet>
        <SheetContent aria-label="Pinned">Pinned order</SheetContent>
      </AriaSheet>
    </SheetOverlay>
  );
  const sheetContent = screen.getByRole('dialog', {name: 'Pinned'}).element();
  await vi.waitFor(() => expect(checkIsFlush(sheetContent)).toBe(true));
  // The event doesn't bubble, so the document hears it on its way down.
  const onSlidOff = (): void => {
    heard.push('event');
  };
  document.addEventListener('react-aria-sheet-close', onSlidOff, {capture: true});
  onTestFinished(() => document.removeEventListener('react-aria-sheet-close', onSlidOff, {capture: true}));

  pushOffScreen(sheetContent);

  await vi.waitFor(() => expect(heard).toEqual(['close', 'event', 'microtask']));
});

test('a menu opened while its sheet still slides in stays in reach once the sheet has arrived', async () => {
  const releaseSlideEnd = holdSlideEnd();
  const onAction = vi.fn();
  const screen = await render(
    <Sheet side="start" isOpen onOpenChange={() => undefined} label={{text: 'Your notebooks'}}>
      <MenuTrigger>
        <Button>Settings</Button>
        <Menu aria-label="Settings" onAction={onAction}>
          <MenuItem id="appearance">Appearance</MenuItem>
        </Menu>
      </MenuTrigger>
    </Sheet>
  );
  await vi.waitFor(() => expect(document.querySelector('[data-entering]')).not.toBeNull());
  screen.getByRole('button', {name: 'Settings'}).element().focus();
  await userEvent.keyboard('{Enter}');

  releaseSlideEnd();

  const item = screen.getByRole('menuitem', {name: 'Appearance'});
  await expect.element(item).toHaveFocus();
  expect(item.element().closest('[inert]')).toBeNull();
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(onAction).toHaveBeenCalledOnce());
  expect(onAction.mock.lastCall?.[0]).toBe('appearance');
});

/*
 * Helpers.
 */

function DrawerDemo({
  side = 'start',
  onEntered,
  onExited
}: {
  side?: Side;
  onEntered: (() => void) | undefined;
  onExited?: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Notebooks</Button>
      <Sheet
        side={side}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        label={{text: 'Your notebooks'}}
        onEntered={onEntered}
        onExited={onExited}
      >
        {/* At the sheet's far edge, as a drawer's is, so the slide carries it furthest under a finger. */}
        <div className={css({display: 'flex', justifyContent: 'flex-end'})}>
          <IconButton glyph={closeGlyph} label="Close notebooks" slot="close" />
        </div>
        <Button>New notebook</Button>
      </Sheet>
    </>
  );
}

function ResponsiveDrawerDemo({onExited}: {onExited: () => void}) {
  const isSheet = useIsSidePanelSheet();
  return isSheet ? <DrawerDemo onEntered={undefined} onExited={onExited} /> : <p>Panel beside the page</p>;
}

/** Puts an end sheet's track back out of sight on the slide's first move. */
function PutBackOnFirstScroll() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const track = ref.current?.closest<HTMLElement>('[data-sheet-scroll]');
    if (track === null || track === undefined) {
      throw new Error('A sheet slides on its own scrolling track.');
    }
    const putBack = (): void => {
      track.scrollLeft = 0;
    };
    track.addEventListener('scroll', putBack, {once: true});
    return () => track.removeEventListener('scroll', putBack);
  }, []);
  return <span ref={ref} />;
}

/**
 * Makes an end sheet's first slide stop two steps in, short of its edge, and drops every `scrollend` the
 * track sends until it rests, as a browser that stops a smooth scroll can.
 */
function StopSlideShort() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const track = ref.current?.closest<HTMLElement>('[data-sheet-scroll]');
    if (track === null || track === undefined) {
      throw new Error('A sheet slides on its own scrolling track.');
    }
    const scrollTo = track.scrollTo.bind(track);
    track.scrollTo = () => {
      track.scrollTo = scrollTo;
      // Mid-scroll, the track sits between its snap points.
      track.style.scrollSnapType = 'none';
      track.scrollLeft = 1;
      // A few frames on, as a slowed smooth scroll's next step lands.
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            track.scrollLeft = 2;
          })
        )
      );
    };
    const dropShortEnd = (event: Event): void => {
      if (event.target === track && track.scrollLeft < window.innerWidth) {
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('scrollend', dropShortEnd, {capture: true});
    return () => window.removeEventListener('scrollend', dropShortEnd, {capture: true});
  }, []);
  return <span ref={ref} />;
}

/**
 * Writes the track's current offset back as a router restoring it does: on the slide's first step, as
 * Chromium can, or at its start before any step, as WebKit can, so the track never sends a `scroll`.
 * @sideEffect Listens on or wraps the sheet's track until then.
 */
function putBackAtRest(sheetContent: Element, when: PutBackMoment): void {
  const track = sheetContent.closest<HTMLElement>('[data-sheet-scroll]');
  if (track === null) {
    throw new Error('A sheet slides on its own scrolling track.');
  }
  const rest = track.scrollLeft;
  if (when === 'first step') {
    track.addEventListener(
      'scroll',
      () => {
        track.scrollLeft = rest;
      },
      {once: true}
    );
    return;
  }
  const scrollTo = track.scrollTo.bind(track);
  track.scrollTo = (...args: [ScrollToOptions?] | [number, number]) => {
    track.scrollTo = scrollTo;
    Reflect.apply(scrollTo, track, args);
    track.scrollLeft = rest;
  };
}

/**
 * Holds back the end of every sheet's slide until the returned release, as a busy machine does.
 * @sideEffect Listens on the window until the test finishes.
 */
function holdSlideEnd(): () => void {
  const held = new Set<EventTarget>();
  const state = {isHolding: true};
  const onScrollEnd = (event: Event): void => {
    if (state.isHolding && event.target instanceof Element && event.target.matches('[data-sheet-scroll]')) {
      event.stopImmediatePropagation();
      held.add(event.target);
    }
  };
  window.addEventListener('scrollend', onScrollEnd, {capture: true});
  onTestFinished(() => window.removeEventListener('scrollend', onScrollEnd, {capture: true}));
  return () => {
    state.isHolding = false;
    for (const track of held) {
      track.dispatchEvent(new Event('scrollend'));
    }
  };
}
