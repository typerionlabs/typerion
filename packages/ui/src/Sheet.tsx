import {useEffect, useEffectEvent, useLayoutEffect, useRef} from 'react';
import type {ReactNode, RefObject} from 'react';
import {Sheet as AriaSheet, SheetContent, SheetOverlay} from 'react-aria-components';

import {sheet} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SheetProps = {
  side: 'start' | 'end';
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Names the sheet: its words, or the id of its heading. */
  label: {readonly text: string} | {readonly headingId: string};
  /** Hears once the sheet has finished sliding in. */
  onEntered?: () => void;
  /** Called once after a close removes the overlay. */
  onExited?: () => void;
  children: ReactNode;
};

/*
 * Constants.
 */

/** Frames a sheet rests at its edge before it counts as slid in. */
const RESTING_FRAMES = 2;

/**
 * The overlay as wide as the window. React Aria sizes it to the page's scroll width each time it
 * renders, a width the overlay itself adds to, so a width read while the page was wider, as when the
 * window narrows with a panel open, held the page that wide and it scrolled sideways.
 */
const OVERLAY_STYLE = {width: '100%'} as const;

/** What a tap in a sheet can act on. */
const TAP_CONTROLS = '[role="dialog"] :is(button, a[href], [role="button"], [role="link"])';

/*
 * Components.
 */

/**
 * A sheet over the whole window from its `side`, such as a phone's drawer or a side panel on a narrow
 * window. A swipe back toward that side, Escape, or a `Button` with `slot="close"` in it closes it.
 * While it's open the page behind is out of reach, and focus moves into it and back to what opened it.
 */
export function Sheet({side, isOpen, onOpenChange, label, onEntered, onExited, children}: SheetProps) {
  const classes = sheet();
  const overlayRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isOpenRef = useRef(isOpen);
  const onExitedRef = useRef(onExited);
  const hearEntered = useEffectEvent(() => onEntered?.());
  useLayoutEffect(() => {
    isOpenRef.current = isOpen;
    onExitedRef.current = onExited;
  }, [isOpen, onExited]);
  // Focus moves in as the sheet opens, not once it has slid in, so Escape closes it from the start.
  // Nothing scrolls, since a sheet sliding in is a scroll of its own.
  useEffect(() => {
    const content = contentRef.current;
    if (isOpen && content !== null && !content.contains(document.activeElement)) {
      content.focus({preventScroll: true});
    }
  }, [isOpen]);
  const hasOnEntered = onEntered !== undefined;
  useEffect(() => {
    if (!isOpen || !hasOnEntered) {
      return undefined;
    }
    return watchEntered(() => overlayRef.current, side, hearEntered);
  }, [isOpen, side, hasOnEntered]);
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    return keepTapsWhileEntering(() => overlayRef.current, side);
  }, [isOpen, side]);
  return (
    <SheetOverlay
      ref={overlayRef}
      className={classes.overlay}
      style={OVERLAY_STYLE}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      position={side}
      swipeDirection={side}
    >
      <AriaSheet className={classes.sheet}>
        <SheetContent
          ref={contentRef}
          className={classes.content}
          aria-label={'text' in label ? label.text : undefined}
          aria-labelledby={'headingId' in label ? label.headingId : undefined}
        >
          {children}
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
 * Whether the sheet in `overlay` rests flush against its `side`'s edge, with nothing in it entering.
 * React Aria marks a slide only once it starts, and may wait to start it, or end the mark before the
 * slide does, so the sheet's place is what says it has arrived.
 */
function checkIsResting(overlay: HTMLElement | null, side: SheetProps['side']): boolean {
  const content = overlay?.querySelector('[role="dialog"]');
  if (overlay === null || content === null || content === undefined) {
    return false;
  }
  if (overlay.matches('[data-entering]') || overlay.querySelector('[data-entering]') !== null) {
    return false;
  }
  const box = content.getBoundingClientRect();
  const isLeft = (side === 'start') === (getComputedStyle(overlay).direction === 'ltr');
  return isLeft ? Math.abs(box.left) < 1 : Math.abs(box.right - window.innerWidth) < 1;
}
