import {isValidElement, useEffect, useId, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {ButtonContext} from 'react-aria-components';

import {Button} from '#/Button.tsx';
import {watchPressLoss} from '#/pressLoss.ts';
import {TOOLTIP_CLOSE_DELAY_MS, TOOLTIP_DELAY_MS, useTooltipPopup} from '#/tooltipLoad.ts';
import {TooltipTrigger} from '#/TooltipTrigger.tsx';
import {tooltip} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ToggletipProps = {
  /** A few sentences on the control, read as its description too. */
  tip: string;
  /** A `Button` with no description of its own, which the tip describes. */
  children: ReactNode;
};

type Opener = 'hover' | 'press';

/*
 * Components.
 */

/** A tooltip a finger can open too, such as the reason a control can't act. */
export function Toggletip({tip, children}: ToggletipProps) {
  assertDescribable(children);
  const tipId = useId();
  return (
    <TipAnchor tip={tip} tipId={tipId}>
      {/* Described by the hidden copy rather than the shown tip, so a reader hears it before it opens. */}
      <ButtonContext value={{'aria-describedby': tipId}}>{children}</ButtonContext>
    </TipAnchor>
  );
}

/**
 * Shows `tip` beside `children`, a React Aria control described by `tipId`, on hover where the device
 * hovers, on keyboard focus, and on a press everywhere. It marks itself `data-open` while the tip shows.
 */
export function TipAnchor({tip, tipId, children}: {tip: string; tipId: string; children: ReactNode}) {
  const {Popup, startLoad} = useTooltipPopup();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [opener, setOpener] = useState<Opener | undefined>(undefined);
  const isPressOpened = opener === 'press';
  const isOpen = opener !== undefined;

  useEffect(() => {
    if (!isPressOpened) {
      return undefined;
    }
    return dismissOnOutsidePointer(
      () => anchorRef.current,
      () => setOpener(undefined)
    );
  }, [isPressOpened]);

  // Wired on the capture phase because the control's own press handling stops the click.
  const toggle = () => {
    startLoad();
    setOpener(isPressOpened ? undefined : 'press');
  };
  return (
    <span
      ref={anchorRef}
      className={tooltip().anchor}
      data-open={isOpen ? '' : undefined}
      onPointerEnter={startLoad}
      onFocus={startLoad}
      onClickCapture={toggle}
    >
      <TooltipTrigger
        delay={TOOLTIP_DELAY_MS}
        closeDelay={TOOLTIP_CLOSE_DELAY_MS}
        shouldCloseOnPress={false}
        isOpen={isOpen}
        // A press opened it, so a hover or focus arriving after keeps it open as the press left it.
        onOpenChange={isOpening => setOpener(current => (isOpening ? (current ?? 'hover') : undefined))}
      >
        {children}
        {Popup !== undefined && <Popup label={tip} kind="tip" />}
      </TooltipTrigger>
      <span id={tipId} hidden>
        {tip}
      </span>
    </span>
  );
}

/*
 * Helpers.
 */

/**
 * Throws unless `children` is one `Button` with no description of its own, since the tip describes the
 * control through `Button`'s context, which any other control, or a description of its own, would lose.
 */
function assertDescribable(children: ReactNode): void {
  if (!isValidElement<{'aria-describedby'?: string}>(children) || children.type !== Button) {
    throw new Error('A toggletip describes one `Button`. Wrap the control in a `Button`.');
  }
  if (children.props['aria-describedby'] !== undefined) {
    throw new Error(
      'A toggletip describes its `Button`, so the button takes no `aria-describedby` of its own.'
    );
  }
}

/**
 * Calls `onDismiss` when a pointer goes down outside the container, then swallows the click that tap
 * produces, so a tap beside an open tip doesn't also hit whatever lay under the finger.
 * @sideEffect Registers window listeners. Returns their removal.
 */
function dismissOnOutsidePointer(readContainer: () => Element | null, onDismiss: () => void): () => void {
  const handlePointerDown = (event: PointerEvent): void => {
    const container = readContainer();
    if (container === null || !(event.target instanceof Node) || container.contains(event.target)) {
      return;
    }
    onDismiss();
    // React Aria presses a control itself when the pointer lifts without a click, so the tap mustn't
    // reach it either.
    event.stopPropagation();
    swallowClickOf(event);
  };
  window.addEventListener('pointerdown', handlePointerDown, {capture: true});
  return () => window.removeEventListener('pointerdown', handlePointerDown, {capture: true});
}

/**
 * Stops the click that `pointerDown` will produce. A normal release waits for that click, while page
 * loss clears the guard immediately.
 * @sideEffect Registers window listeners that remove themselves.
 */
function swallowClickOf(pointerDown: PointerEvent): void {
  const swallow = (event: MouseEvent): void => {
    event.stopPropagation();
    event.preventDefault();
  };
  const removeClick = (): void => window.removeEventListener('click', swallow, {capture: true});
  const release = (event: Event): void => {
    const isPointerEnd = event instanceof PointerEvent;
    if (isPointerEnd && event.pointerId !== pointerDown.pointerId) {
      return;
    }
    stopWatchingLoss();
    window.removeEventListener('pointerup', release, {capture: true});
    window.removeEventListener('pointercancel', release, {capture: true});
    if (isPointerEnd) {
      setTimeout(removeClick);
    } else {
      removeClick();
    }
  };
  const stopWatchingLoss = watchPressLoss(release);
  window.addEventListener('click', swallow, {capture: true});
  window.addEventListener('pointerup', release, {capture: true});
  window.addEventListener('pointercancel', release, {capture: true});
}
