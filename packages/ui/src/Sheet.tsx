import {useEffect, useEffectEvent, useLayoutEffect, useRef} from 'react';
import type {ReactNode, RefObject} from 'react';
import {Sheet as AriaSheet, SheetContent, SheetOverlay} from 'react-aria-components';

import {focusOverlayControl, handleOverlayFocus} from '#/overlayFocus.ts';
import {SheetEntryContext} from '#/sheetEntry.ts';
import {sheet} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SheetProps = {
  side: 'start' | 'end';
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Names the sheet: its words, or the id of its heading. */
  label:
    | {readonly text: string; readonly headingId?: never}
    | {readonly text?: never; readonly headingId: string};
  /** An edge-to-edge body owns its padding and scrolling, so its scrollbar reaches the frame. */
  layout?: 'padded' | 'edge';
  /**
   * Whether markup drawn in the sheet's place, such as a drawer the page showed before its code loaded,
   * still covers it. A covered sheet slides in beneath out of reach, and a press on the cover never closes
   * it, since the cover takes the press. Once uncovered it rests at its edge at once, so nothing moves, and
   * focus moves into it.
   */
  isCovered?: boolean;
  /** Hears once each opening, when the sheet has finished sliding in. */
  onEntered?: () => void;
  /** Called once after a close removes the overlay. */
  onExited?: () => void;
  children: ReactNode;
};

type SlideGuard = {
  takeKnockedClose: () => boolean;
  stop: () => void;
};

/*
 * Constants.
 */

/** Frames a sheet rests at its edge before it counts as slid in. */
const RESTING_FRAMES = 2;

/**
 * Frames the track sits still before a slide counts as stopped. More than any slide waits between
 * moves, and more than a finished slide takes to send its own `scrollend`.
 */
const STILL_FRAMES = 6;

/**
 * The overlay as wide as the window. React Aria sizes it to the page's scroll width each time it
 * renders, a width the overlay itself adds to, so a width read while the page was wider, as when the
 * window narrows with a panel open, held the page that wide and it scrolled sideways.
 */
const OVERLAY_STYLE = {width: '100%'} as const;

/**
 * React Aria's sheet, as of `react-aria-components` 1.22.1, closes once its content has been on screen
 * and then leaves it. It calls `onOpenChange(false)` and then dispatches this event on the overlay, in
 * the same task.
 */
const SLID_OFF_EVENT = 'react-aria-sheet-close';

/** Pointers a reader moves the sheet with, as a swipe. A mouse moves it only by its wheel. */
const SWIPING_POINTERS: ReadonlySet<string> = new Set(['touch', 'pen']);

/** How soon after a wheel turns the track starts moving, for the wheel to count as moving it. */
const WHEEL_REACH_MS = 150;

/** What a tap in a sheet can act on. */
const TAP_CONTROLS = '[role="dialog"] :is(button, a[href], [role="button"], [role="link"])';

/*
 * Components.
 */

/**
 * A sheet over the whole window from its `side`, such as a phone's drawer or a side panel on a narrow
 * window. A swipe back toward that side, Escape, or a `Button` with `slot="close"` in it closes it.
 * While it's open the page behind is out of reach, and focus moves into it and back to what opened it.
 *
 * `isOpen` holds the open state, and React Aria's sheet only asks to change it. So a scroll no reader
 * started, such as focus or `scrollIntoView` moving its track, neither closes it nor leaves it short of
 * its edge.
 */
export function Sheet({
  side,
  isOpen,
  onOpenChange,
  label,
  layout,
  isCovered = false,
  onEntered,
  onExited,
  children
}: SheetProps) {
  const classes = sheet({layout});
  const overlayRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isOpenRef = useRef(isOpen);
  const onExitedRef = useRef(onExited);
  const requestOpenChange = useSlide({isOpen, side, overlayRef, onOpenChange, onEntered});
  useLayoutEffect(() => {
    isOpenRef.current = isOpen;
    onExitedRef.current = onExited;
  }, [isOpen, onExited]);
  useCover({isCovered, isOpen, side, overlayRef, contentRef});
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    return keepTapsWhileEntering(() => overlayRef.current, side);
  }, [isOpen, side]);
  useEffect(() => {
    if (isOpen) {
      return undefined;
    }
    return finishExit(() => overlayRef.current, side);
  }, [isOpen, side]);
  return (
    <SheetOverlay
      ref={overlayRef}
      className={classes.overlay}
      style={OVERLAY_STYLE}
      isOpen={isOpen}
      onOpenChange={next => {
        if (next || !isCovered) {
          requestOpenChange(next);
        }
      }}
      position={side}
      swipeDirection={side}
    >
      <AriaSheet className={classes.sheet}>
        <SheetContent
          ref={contentRef}
          className={classes.content}
          aria-label={label.text}
          aria-labelledby={label.headingId}
          render={props => <section {...props} onFocusCapture={handleOverlayFocus} />}
        >
          <SheetEntryContext value={run => waitForEntry(overlayRef.current, run)}>
            {children}
          </SheetEntryContext>
          {onExited !== undefined && (
            <SheetExitObserver contentRef={contentRef} isOpenRef={isOpenRef} onExitedRef={onExitedRef} />
          )}
        </SheetContent>
      </AriaSheet>
    </SheetOverlay>
  );
}

/** The native exit keeps this child mounted after `isOpen` becomes false. */
function SheetExitObserver({
  contentRef,
  isOpenRef,
  onExitedRef
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  isOpenRef: RefObject<boolean>;
  onExitedRef: RefObject<(() => void) | undefined>;
}) {
  useEffect(() => {
    const content = contentRef.current;
    return () => notifyExited(content, isOpenRef, onExitedRef);
  }, [contentRef, isOpenRef, onExitedRef]);
  return undefined;
}

/**
 * Hears when the sheet has slid in, and returns the `onOpenChange` to hand React Aria. That holds a close
 * back one microtask, and drops it when the sheet slid off by a scroll no reader started.
 * @sideEffect Listens on the overlay while the sheet is open.
 */
function useSlide({
  isOpen,
  side,
  overlayRef,
  onOpenChange,
  onEntered
}: {
  isOpen: boolean;
  side: SheetProps['side'];
  overlayRef: RefObject<HTMLDivElement | null>;
  onOpenChange: (isOpen: boolean) => void;
  onEntered: (() => void) | undefined;
}): (isOpen: boolean) => void {
  const hearEntered = useEffectEvent(() => onEntered?.());
  const hasOnEntered = onEntered !== undefined;
  useEffect(() => {
    if (!isOpen || !hasOnEntered) {
      return undefined;
    }
    return watchEntered(() => overlayRef.current, side, hearEntered);
  }, [isOpen, side, hasOnEntered, overlayRef]);
  const guardRef = useRef<SlideGuard | undefined>(undefined);
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const guard = guardSlide(() => overlayRef.current, side);
    guardRef.current = guard;
    return () => {
      guard.stop();
      guardRef.current = undefined;
    };
  }, [isOpen, side, overlayRef]);
  return next => {
    const guard = guardRef.current;
    if (next || guard === undefined) {
      onOpenChange(next);
      return;
    }
    // The slide-off event follows the ask in the same task, so it is in by the next microtask.
    // A sheet closed in between, as by its parent, no longer guards anything and is let go.
    queueMicrotask(() => {
      if (guardRef.current !== guard || !guard.takeKnockedClose()) {
        onOpenChange(false);
      }
    });
  };
}

/**
 * Keeps covered and closing content out of reach. Closing content cannot reclaim focus through a late
 * entry autofocus. An uncovered sheet rests at its edge at once, without a frame of movement.
 * @sideEffect Marks the content inert, scrolls the track and moves focus.
 */
function useCover({
  isCovered,
  isOpen,
  side,
  overlayRef,
  contentRef
}: {
  isCovered: boolean;
  isOpen: boolean;
  side: SheetProps['side'];
  overlayRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
}): void {
  const wasCoveredRef = useRef(isCovered);
  // Focus moves in as the sheet opens or is uncovered, not once it has slid in, so Escape closes it
  // from the start. Nothing scrolls, since a sheet sliding in is a scroll of its own.
  useEffect(() => {
    const content = contentRef.current;
    if (isOpen && !isCovered && content !== null && !content.contains(document.activeElement)) {
      focusOverlayControl(content);
    }
  }, [isOpen, isCovered, contentRef]);
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (content !== null) {
      content.inert = isCovered || !isOpen;
    }
    const wasCovered = wasCoveredRef.current;
    wasCoveredRef.current = isCovered;
    const track = overlayRef.current?.querySelector<HTMLElement>('[data-sheet-scroll]') ?? undefined;
    if (wasCovered && !isCovered && isOpen && track !== undefined) {
      slideIn(track, overlayRef.current, side);
    }
  }, [isCovered, isOpen, side, overlayRef, contentRef]);
}

/*
 * Helpers.
 */

/** @sideEffect Notifies the latest listener after a closed overlay leaves the document. */
function notifyExited(
  content: HTMLElement | null,
  isOpenRef: RefObject<boolean>,
  onExitedRef: RefObject<(() => void) | undefined>
): void {
  if (content === null || content.isConnected || isOpenRef.current) {
    return;
  }
  onExitedRef.current?.();
}

/**
 * While a sheet slides in, React Aria's own slide is left alone. Once it has stopped, a scroll no touch,
 * pen or wheel started neither closes the sheet nor leaves it short of its edge, and the sheet moves at
 * once to rest. A swipe, a wheel, Escape, a press outside and a close button still close it. The track
 * moving while a finger or pen is down on it, or just after a wheel, is a reader's, until it stops. A tap
 * that moves nothing owns nothing, so a control it presses can't knock the sheet away.
 * @sideEffect Listens on the overlay and its track until the returned stop, and scrolls the track.
 */
function guardSlide(readOverlay: () => HTMLElement | null, side: SheetProps['side']): SlideGuard {
  const heard = {
    isOwned: false,
    isPointerDown: false,
    isTouchDown: false,
    hasSlidOff: false,
    wheelAt: Number.NEGATIVE_INFINITY
  };
  let frame = 0;
  let stopStill = (): void => undefined;
  let stopEntryWatch = (): void => undefined;
  const keyboard = {frame: 0};
  const overlay = readOverlay();
  const track = overlay?.querySelector<HTMLElement>('[data-sheet-scroll]') ?? undefined;
  const resume = (): void => {
    if (track !== undefined && !checkIsResting(readOverlay(), side)) {
      slideIn(track, readOverlay(), side);
    }
  };
  const onPointerDown = (event: PointerEvent): void => {
    heard.isPointerDown = SWIPING_POINTERS.has(event.pointerType);
  };
  const onPointerUp = (): void => {
    heard.isPointerDown = false;
  };
  // Native panning cancels the pointer before its first scroll, but the finger is still down.
  const onTouch = (event: TouchEvent): void => {
    heard.isTouchDown = event.touches.length > 0;
  };
  const onWheel = (event: WheelEvent): void => {
    heard.wheelAt = event.timeStamp;
  };
  const onScroll = (event: Event): void => {
    if (heard.isPointerDown || heard.isTouchDown || event.timeStamp - heard.wheelAt < WHEEL_REACH_MS) {
      heard.isOwned = true;
    }
  };
  const onSlidOff = (): void => {
    heard.hasSlidOff = true;
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab' || event.ctrlKey || event.metaKey) {
      return;
    }
    // Native Tab scrolling can strand the entry scroll before React Aria marks it complete.
    cancelAnimationFrame(keyboard.frame);
    keyboard.frame = requestAnimationFrame(() => {
      if (!heard.isOwned && !heard.isPointerDown && !heard.isTouchDown) {
        resume();
      }
    });
  };
  const onScrollEnd = (): void => {
    if (heard.isPointerDown || heard.isTouchDown) {
      return;
    }
    if (heard.isOwned) {
      // The native `scrollend` can precede React Aria's offscreen intersection and close request.
      heard.isOwned = !checkIsPartlyOnScreen(readOverlay());
      return;
    }
    // React Aria jumps the sheet out of sight and then slides it in, and its own slide is left to it. A
    // scroll that ends after that, part way in, was cut short, as by focus moving the track, and
    // carries on to the edge, a frame later so the scroll that just ended has settled.
    frame = requestAnimationFrame(() => {
      const current = readOverlay();
      if (!checkIsEntering(current) && checkIsPartlyOnScreen(current)) {
        resume();
      }
    });
    // One that ends wholly out of sight before any of the sheet showed, as when a router restores the
    // track's last offset just as the slide starts, carries on too, once the track has stayed still, so
    // React Aria's own jump out of sight before its slide is left alone.
    stopStill();
    stopStill = whenStill(
      track,
      () => {
        const current = readOverlay();
        const isReaders = heard.isOwned || heard.isPointerDown || heard.isTouchDown;
        if (!isReaders && !checkIsEntering(current) && !checkIsPartlyOnScreen(current)) {
          resume();
        }
      },
      'stop'
    );
  };
  // A slide with nothing to do, as when a router restored the track to rest before it started, never
  // moves, so the browser never sends the `scrollend` React Aria waits for, and the sheet would stay
  // marked as entering. A slide the browser stopped short sends none either. Once an entering track has
  // stayed still, the one is sent and the other carries on to the edge.
  const onEnteringChange = (): void => {
    const current = readOverlay();
    if (track === undefined || !checkIsEntering(current)) {
      return;
    }
    stopEntryWatch();
    stopEntryWatch = whenStill(
      track,
      () => {
        const now = readOverlay();
        const isReaders = heard.isOwned || heard.isPointerDown || heard.isTouchDown;
        if (isReaders || !checkIsEntering(now)) {
          return;
        }
        if (checkIsAtEdge(now, side)) {
          track.dispatchEvent(new Event('scrollend'));
        } else {
          slideIn(track, now, side);
        }
      },
      'restart'
    );
  };
  const enteringObserver = new MutationObserver(onEnteringChange);
  if (overlay !== null) {
    enteringObserver.observe(overlay, {attributes: true, attributeFilter: ['data-entering']});
  }
  onEnteringChange();
  overlay?.addEventListener('pointerdown', onPointerDown, {capture: true});
  overlay?.addEventListener('keydown', onKeyDown, {capture: true});
  overlay?.addEventListener('touchstart', onTouch, {capture: true, passive: true});
  overlay?.addEventListener('wheel', onWheel, {capture: true, passive: true});
  overlay?.addEventListener(SLID_OFF_EVENT, onSlidOff);
  document.addEventListener('pointerup', onPointerUp, {capture: true});
  document.addEventListener('pointercancel', onPointerUp, {capture: true});
  document.addEventListener('touchend', onTouch, {capture: true, passive: true});
  document.addEventListener('touchcancel', onTouch, {capture: true, passive: true});
  track?.addEventListener('scroll', onScroll, {passive: true});
  track?.addEventListener('scrollend', onScrollEnd);
  return {
    takeKnockedClose: () => {
      const isKnocked = heard.hasSlidOff && !heard.isOwned;
      heard.hasSlidOff = false;
      if (isKnocked) {
        resume();
      }
      return isKnocked;
    },
    stop: () => {
      stopStill();
      stopEntryWatch();
      enteringObserver.disconnect();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(keyboard.frame);
      overlay?.removeEventListener('pointerdown', onPointerDown, {capture: true});
      overlay?.removeEventListener('keydown', onKeyDown, {capture: true});
      overlay?.removeEventListener('touchstart', onTouch, {capture: true});
      overlay?.removeEventListener('wheel', onWheel, {capture: true});
      overlay?.removeEventListener(SLID_OFF_EVENT, onSlidOff);
      document.removeEventListener('pointerup', onPointerUp, {capture: true});
      document.removeEventListener('pointercancel', onPointerUp, {capture: true});
      document.removeEventListener('touchend', onTouch, {capture: true});
      document.removeEventListener('touchcancel', onTouch, {capture: true});
      track?.removeEventListener('scroll', onScroll);
      track?.removeEventListener('scrollend', onScrollEnd);
    }
  };
}

/**
 * Moves `track` at once to where React Aria rests the sheet. Its track spans two windows: a sheet that
 * leaves to the left rests at its start, and one that leaves to the right one window in. The move is
 * instant because the browser drops a smooth scroll on a track another scroll has just left.
 * @sideEffect Scrolls the track.
 */
function slideIn(track: HTMLElement, overlay: HTMLElement | null, side: SheetProps['side']): void {
  if (overlay === null) {
    return;
  }
  const isLeft = (side === 'start') === (getComputedStyle(overlay).direction === 'ltr');
  track.scrollTo({left: isLeft ? 0 : window.innerWidth, behavior: 'instant'});
}

/**
 * Carries a closing sheet off screen when something other than its slide moves the track back, as a
 * router restoring the track's last offset after a link in the sheet changes the page does. React Aria
 * removes the sheet only once none of it is on screen, so a slide cut short would leave it painted over
 * the page, out of reach, for good. Once the track has stayed still with some of the sheet showing, it
 * moves at once to where the sheet leaves. A closing sheet takes no pointer, so no reader moves it.
 * @sideEffect Listens on the track until the returned stop, and scrolls it.
 */
function finishExit(readOverlay: () => HTMLElement | null, side: SheetProps['side']): () => void {
  const track = readOverlay()?.querySelector<HTMLElement>('[data-sheet-scroll]') ?? undefined;
  if (track === undefined) {
    return () => undefined;
  }
  const watch = {isWatching: false, stop: (): void => undefined};
  const watchTrack = (): void => {
    if (watch.isWatching) {
      return;
    }
    watch.isWatching = true;
    watch.stop = whenStill(
      track,
      () => {
        watch.isWatching = false;
        const overlay = readOverlay();
        if (overlay?.matches('[data-exiting]') === true && checkIsPartlyOnScreen(overlay)) {
          slideOff(track, overlay, side);
        }
      },
      'restart'
    );
  };
  // WebKit sends no `scroll` when the track is put back before the slide's first step, so the watch
  // starts with the close too.
  watchTrack();
  track.addEventListener('scroll', watchTrack, {passive: true});
  return () => {
    watch.stop();
    track.removeEventListener('scroll', watchTrack);
  };
}

/**
 * Moves `track` at once to where React Aria takes the sheet as it leaves, the other end of its span from
 * where `slideIn` rests it.
 * @sideEffect Scrolls the track.
 */
function slideOff(track: HTMLElement, overlay: HTMLElement, side: SheetProps['side']): void {
  const isLeft = (side === 'start') === (getComputedStyle(overlay).direction === 'ltr');
  track.scrollTo({left: isLeft ? window.innerWidth : 0, behavior: 'instant'});
}

/**
 * Hands a tap made while the sheet slides in to the control it was meant for. The pointer lands where
 * the control was as the tap began, and the click where the slide has since moved it, so React Aria,
 * which presses only what took the pointer, would drop it. A click that reaches a control the pointer
 * didn't start on is passed to that control instead.
 * @sideEffect Listens on the document in the capture phase until the returned stop.
 */
function keepTapsWhileEntering(readOverlay: () => HTMLElement | null, side: SheetProps['side']): () => void {
  const pressed: {target: Element | undefined} = {target: undefined};
  const onPointerDown = (event: PointerEvent): void => {
    const overlay = readOverlay();
    const target = event.target instanceof Element ? event.target : undefined;
    const isEntering = !checkIsResting(overlay, side) && overlay?.matches('[data-exiting]') === false;
    pressed.target =
      isEntering && target !== undefined && overlay?.contains(target) === true ? target : undefined;
  };
  const onClick = (event: MouseEvent): void => {
    const down = pressed.target;
    pressed.target = undefined;
    // A keyboard's click has no `detail`, and never lands anywhere but where it was aimed.
    if (down === undefined || event.detail === 0 || !(event.target instanceof Element)) {
      return;
    }
    const control = event.target.closest<HTMLElement>(TAP_CONTROLS);
    if (control === null || control.contains(down)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    control.click();
  };
  document.addEventListener('pointerdown', onPointerDown, {capture: true});
  document.addEventListener('click', onClick, {capture: true});
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, {capture: true});
    document.removeEventListener('click', onClick, {capture: true});
  };
}

/**
 * Calls `onEntered` once the sheet in the overlay `readOverlay` finds has rested at its `side`'s edge
 * for a few frames running.
 * @sideEffect Reads the sheet's place each frame until then. Returns the stop.
 */
function watchEntered(
  readOverlay: () => HTMLElement | null,
  side: SheetProps['side'],
  onEntered: () => void
): () => void {
  let frame = 0;
  let restingFrames = 0;
  const watch = (): void => {
    restingFrames = checkIsResting(readOverlay(), side) ? restingFrames + 1 : 0;
    if (restingFrames >= RESTING_FRAMES) {
      onEntered();
      return;
    }
    frame = requestAnimationFrame(watch);
  };
  frame = requestAnimationFrame(watch);
  return () => cancelAnimationFrame(frame);
}

/**
 * Runs `run` once `track` has stayed still for a few frames. On a move, `'stop'` ends the wait without
 * running it, for a scroll under way that ends with its own `scrollend`. `'restart'` counts again from
 * the move, for a scroll that may stop without one.
 * @sideEffect Reads the track each frame until then. Returns the stop.
 */
function whenStill(track: HTMLElement | undefined, run: () => void, onMove: 'stop' | 'restart'): () => void {
  if (track === undefined) {
    return () => undefined;
  }
  const still = {left: track.scrollLeft, frames: 0, frame: 0};
  const watch = (): void => {
    if (track.scrollLeft !== still.left) {
      if (onMove === 'stop') {
        return;
      }
      still.left = track.scrollLeft;
      still.frames = 0;
    }
    still.frames += 1;
    if (still.frames >= STILL_FRAMES) {
      run();
      return;
    }
    still.frame = requestAnimationFrame(watch);
  };
  still.frame = requestAnimationFrame(watch);
  return () => cancelAnimationFrame(still.frame);
}

/**
 * Runs `run` once React Aria has slid the sheet in `overlay` in, and so put the page behind out of reach.
 * A sheet that closes first never runs it.
 * @sideEffect Observes the overlay until then, or until the returned cancel.
 */
function waitForEntry(overlay: HTMLElement | null, run: () => void): () => void {
  if (overlay === null || !checkIsEntering(overlay)) {
    run();
    return () => undefined;
  }
  const observer = new MutationObserver(() => {
    if (!overlay.isConnected) {
      observer.disconnect();
      return;
    }
    if (!checkIsEntering(overlay)) {
      observer.disconnect();
      run();
    }
  });
  observer.observe(overlay, {subtree: true, attributes: true, attributeFilter: ['data-entering']});
  return () => observer.disconnect();
}

/** Whether React Aria is still sliding the sheet in `overlay` in, by its own mark. */
function checkIsEntering(overlay: HTMLElement | null): boolean {
  if (overlay === null) {
    return false;
  }
  return overlay.matches('[data-entering]') || overlay.querySelector('[data-entering]') !== null;
}

/** Whether any of the sheet in `overlay` is on screen. */
function checkIsPartlyOnScreen(overlay: HTMLElement | null): boolean {
  const box = overlay?.querySelector('[role="dialog"]')?.getBoundingClientRect();
  return box !== undefined && box.right > 0 && box.left < window.innerWidth;
}

/**
 * Whether the sheet in `overlay` rests flush against its `side`'s edge, with nothing in it entering.
 * React Aria marks a slide only once it starts, and may wait to start it, or end the mark before the
 * slide does, so the sheet's place is what says it has arrived.
 */
function checkIsResting(overlay: HTMLElement | null, side: SheetProps['side']): boolean {
  return !checkIsEntering(overlay) && checkIsAtEdge(overlay, side);
}

/** Whether the sheet in `overlay` sits flush against its `side`'s edge, whatever React Aria marks. */
function checkIsAtEdge(overlay: HTMLElement | null, side: SheetProps['side']): boolean {
  const content = overlay?.querySelector('[role="dialog"]');
  if (overlay === null || content === null || content === undefined) {
    return false;
  }
  const box = content.getBoundingClientRect();
  const isLeft = (side === 'start') === (getComputedStyle(overlay).direction === 'ltr');
  return isLeft ? Math.abs(box.left) < 1 : Math.abs(box.right - window.innerWidth) < 1;
}
