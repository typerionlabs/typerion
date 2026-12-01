import {formatControlValue} from '@typerionlabs/format/numbers';
import {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {CSSProperties, PointerEvent, RefObject} from 'react';
import {useLocale} from 'react-aria-components';

import {ControlHead} from '#/ControlHead.tsx';
import {useEarlyInput} from '#/earlyInput.ts';
import {joinUnit} from '#/numberText.ts';
import {watchPressLoss} from '#/pressLoss.ts';
import {ResetButton} from '#/ResetButton.tsx';
import {readThumbPx, readTouchIntent, useTouchOwnership, useValueText} from '#/sliderInput.ts';
import type {SliderTouch} from '#/sliderInput.ts';
import {
  checkTrack,
  computeKeyValue,
  computeNativePosition,
  computeNativeRange,
  computeNativeValue,
  computePointerValue,
  computeTrackPlace
} from '#/sliderScale.ts';
import type {SliderScale, SliderTrack} from '#/sliderScale.ts';
import {SLIDER_VARS} from '#/theme/controlVars.ts';
import type {ControlInteraction} from '#/types/controls.ts';
import {useIsHydrated} from '#/useIsHydrated.ts';
import {ValueBox} from '#/ValueBox.tsx';
import {controlHead, slider} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/** A pair of values, low then high. */
export type RangeValue = readonly [number, number];

export type RangeSliderProps = {
  label: string;
  value: RangeValue;
  min: number;
  max: number;
  /** Without one, the thumbs move freely and an arrow key moves one a hundredth of the span. */
  step?: number;
  /** Where the author set the pair, which Reset goes back to. */
  defaultValue: RangeValue;
  /** `log` spreads each order of magnitude evenly, for a span such as 0.01 to 100. */
  scale?: SliderScale;
  /** Runs from `max` at the left to `min` at the right. */
  isReversed?: boolean;
  /** Written after the pair, such as `km`. */
  unit?: string;
} & ControlInteraction<(value: RangeValue) => void>;

type End = 'low' | 'high';

/** The pointer dragging a thumb, and the value of the end it leaves where it is. */
type Drag = {
  readonly pointerId: number;
  readonly fixed: number;
  readonly release: () => void;
  readonly touch: SliderTouch | undefined;
};

/*
 * Components.
 */

/**
 * Two thumbs on one track, and a typed box for each end. Each thumb is a native range input, so each is
 * a slider to a screen reader and to the arrow keys, and each moves before the page's code loads. The
 * pair always reads low then high: a thumb moved past the other takes its place, by pointer, key or
 * typing, and focus follows the thumb that moved, so two thumbs at one place can each be pulled out
 * either way.
 */
export function RangeSlider({
  label,
  value,
  onChange,
  isDisabled = false,
  min,
  max,
  step,
  defaultValue,
  scale = 'linear',
  isReversed = false,
  unit
}: RangeSliderProps) {
  const track: SliderTrack = {min, max, step, scale, isReversed};
  checkTrack(label, track);
  const inputId = useId();
  const {lowRef, highRef, trackRef, moveEnd, drag, reset} = useRangeInteraction({
    track,
    value,
    defaultValue,
    onChange,
    isDisabled
  });
  const isHydrated = useIsHydrated();
  const [low, high] = value;

  const classes = slider();
  const head = controlHead();
  const thumbShared = {
    track,
    label,
    unit,
    className: classes.thumb,
    isDisabled,
    readIsDragHeld: drag.readIsHeld,
    moveEnd
  };
  return (
    <div className={classes.root} data-disabled={isDisabled ? '' : undefined}>
      <ControlHead
        name={<span className={head.name}>{label}</span>}
        end={
          <>
            <span className={classes.pair}>
              <ValueBox
                id={`${inputId}-low-value`}
                value={low}
                name={`${label}, low`}
                min={min}
                max={max}
                isDisabled={isDisabled}
                className={classes.valueBox}
                onCommit={typed => moveEnd('low', typed)}
              />
              <span aria-hidden="true">–</span>
              <ValueBox
                id={`${inputId}-high-value`}
                value={high}
                name={`${label}, high`}
                min={min}
                max={max}
                isDisabled={isDisabled}
                className={classes.valueBox}
                onCommit={typed => moveEnd('high', typed)}
              />
              {unit}
            </span>
            <ResetButton
              name={label}
              isDisabled={isDisabled}
              isAtDefault={checkIsSamePair(value, defaultValue)}
              onReset={reset}
            />
          </>
        }
      />
      <div className={classes.line}>
        <div
          className={classes.track}
          ref={trackRef}
          role="group"
          aria-label={label}
          data-disabled={isDisabled ? '' : undefined}
          data-hydrated={isHydrated ? '' : undefined}
          data-dragging={drag.isDragging ? '' : undefined}
          style={computeFillVars(track, value)}
          {...drag.trackHandlers}
        >
          <RangeThumb {...thumbShared} rangeEnd="low" id={`${inputId}-low`} inputRef={lowRef} own={low} />
          <RangeThumb {...thumbShared} rangeEnd="high" id={`${inputId}-high`} inputRef={highRef} own={high} />
        </div>
      </div>
    </div>
  );
}

/** One end's native range input, which a keyboard, a screen reader, and before hydration a pointer move. */
function RangeThumb({
  rangeEnd,
  id,
  inputRef,
  own,
  track,
  label,
  unit,
  className,
  isDisabled,
  readIsDragHeld,
  moveEnd
}: {
  rangeEnd: End;
  id: string;
  inputRef: RefObject<HTMLInputElement | null>;
  own: number;
  track: SliderTrack;
  label: string;
  unit: string | undefined;
  className: string;
  isDisabled: boolean;
  readIsDragHeld: () => boolean;
  moveEnd: (end: End, moved: number) => void;
}) {
  const {locale} = useLocale();
  const valueText = joinUnit(formatControlValue(own, locale), unit);
  const availability = isDisabled ? 'disabled' : 'enabled';
  const readCanAcceptNativeChange = useTouchOwnership(inputRef, availability);
  useValueText(inputRef, valueText);
  useEarlyInput(
    id,
    early => {
      const position = Number(early);
      if (Number.isFinite(position)) {
        moveEnd(rangeEnd, computeNativeValue(track, position));
      }
    },
    availability
  );
  const native = computeNativeRange(track);
  return (
    <input
      className={className}
      id={id}
      ref={inputRef}
      type="range"
      disabled={isDisabled}
      dir={track.isReversed ? 'rtl' : undefined}
      aria-label={`${label}, ${rangeEnd}`}
      min={native.min}
      max={native.max}
      step={native.step}
      value={computeNativePosition(track, own)}
      aria-valuetext={valueText}
      // As a single slider's, the head script may drop the value text before hydration.
      suppressHydrationWarning
      onChange={event => {
        // A drag the track follows moves the thumbs itself.
        if (!isDisabled && !readIsDragHeld() && readCanAcceptNativeChange()) {
          moveEnd(rangeEnd, computeNativeValue(track, Number(event.currentTarget.value)));
        }
      }}
      onKeyDown={event => {
        if (isDisabled) {
          return;
        }
        const next = computeKeyValue(track, own, event.key);
        if (next !== undefined) {
          event.preventDefault();
          moveEnd(rangeEnd, next);
        }
      }}
    />
  );
}

/*
 * Hooks.
 */

/**
 * Both thumbs share one accepted-value and gesture lifetime.
 * @sideEffect Registers pair input effects.
 */
function useRangeInteraction({
  track,
  value,
  defaultValue,
  onChange,
  isDisabled
}: {
  track: SliderTrack;
  value: RangeValue;
  defaultValue: RangeValue;
  onChange: RangeSliderProps['onChange'];
  isDisabled: boolean;
}) {
  const lowRef = useRef<HTMLInputElement>(null);
  const highRef = useRef<HTMLInputElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const {move, moveEnd} = usePairMoves({value, onChange, isDisabled, lowRef, highRef, trackRef});
  const drag = useThumbDrag({track, value, isDisabled, trackRef, lowRef, highRef, move});
  const reset = (): void => {
    if (isDisabled) {
      return;
    }
    onChange?.(defaultValue);
    lowRef.current?.focus();
  };
  return {lowRef, highRef, trackRef, moveEnd, drag, reset};
}

/**
 * How the pair moves, low then high whichever end moves past the other, with focus following the moved
 * end's thumb.
 * @sideEffect Calls `onChange` and moves focus.
 */
function usePairMoves({
  value,
  onChange,
  isDisabled,
  lowRef,
  highRef,
  trackRef
}: {
  value: RangeValue;
  onChange: ((value: RangeValue) => void) | undefined;
  isDisabled: boolean;
  lowRef: RefObject<HTMLInputElement | null>;
  highRef: RefObject<HTMLInputElement | null>;
  trackRef: RefObject<HTMLDivElement | null>;
}) {
  // The pair last sent, with the value it was sent from. Moves heard in one commit, as both ends adopted
  // on hydration are, build on each other rather than on the value they all began from.
  const sentRef = useRef<{from: RangeValue; pair: RangeValue} | undefined>(undefined);
  useLayoutEffect(() => {
    if (isDisabled) {
      // Only the owner's accepted `value` crosses an unavailable interval.
      sentRef.current = undefined;
    }
  }, [isDisabled]);
  const readPair = (): RangeValue => (sentRef.current?.from === value ? sentRef.current.pair : value);

  /** Sends the pair a moved end makes with the other, low then high, and focuses the moved end's thumb. */
  const move = (moved: number, other: number): void => {
    if (isDisabled || onChange === undefined) {
      return;
    }
    const next: RangeValue = [Math.min(moved, other), Math.max(moved, other)];
    const [shownLow, shownHigh] = readPair();
    if (next[0] !== shownLow || next[1] !== shownHigh) {
      sentRef.current = {from: value, pair: next};
      onChange(next);
    }
    const movedRef = moved < other ? lowRef : highRef;
    const focused = document.activeElement;
    if (movedRef.current !== null && focused !== movedRef.current && trackRef.current?.contains(focused)) {
      movedRef.current.focus();
    }
  };
  /** Moves one end, the other staying where the latest pair has it. */
  const moveEnd = (end: End, moved: number): void => {
    const [pairLow, pairHigh] = readPair();
    move(moved, end === 'low' ? pairHigh : pairLow);
  };
  return {move, moveEnd};
}

/**
 * The nearer thumb follows a mouse immediately. A finger waits for a horizontal drag or a released
 * tap, leaving vertical gestures to the page. The other end stays fixed so thumbs can cross.
 * @sideEffect Captures the pointer on the track while it drags, and focuses the thumb it drags.
 */
function useThumbDrag({
  track,
  value,
  isDisabled,
  trackRef,
  lowRef,
  highRef,
  move
}: {
  track: SliderTrack;
  value: RangeValue;
  isDisabled: boolean;
  trackRef: RefObject<HTMLDivElement | null>;
  lowRef: RefObject<HTMLInputElement | null>;
  highRef: RefObject<HTMLInputElement | null>;
  move: (moved: number, other: number) => void;
}) {
  const dragRef = useRef<Drag | undefined>(undefined);
  // Whether a pointer is dragging a thumb, which rings the thumb it holds.
  const [isDragging, setIsDragging] = useState(false);
  const [low, high] = value;
  const readPointerValue = (clientX: number): number => {
    const box = trackRef.current?.getBoundingClientRect();
    return box === undefined ? low : computePointerValue(track, box, readThumbPx(), clientX);
  };
  const endDrag = (): void => {
    dragRef.current?.release();
  };
  useLayoutEffect(() => {
    if (isDisabled) {
      dragRef.current?.release();
    }
  }, [isDisabled]);
  useEffect(() => () => dragRef.current?.release(), []);
  return {
    isDragging,
    readIsHeld: (): boolean => dragRef.current !== undefined,
    trackHandlers: {
      onPointerDown: (event: PointerEvent<HTMLDivElement>): void => {
        if (isDisabled || event.button !== 0) {
          return;
        }
        const at = readPointerValue(event.clientX);
        // From two at one place, either thumb is nearer, since it may pass the other.
        const isLowNearer = Math.abs(at - low) <= Math.abs(at - high);
        const thumbInput = isLowNearer ? lowRef.current : highRef.current;
        event.preventDefault();
        endDrag();
        const element = event.currentTarget;
        const pointerId = event.pointerId;
        const release = (): void => {
          stopWatchingLoss();
          dragRef.current = undefined;
          if (element.hasPointerCapture(pointerId)) {
            element.releasePointerCapture(pointerId);
          }
          setIsDragging(false);
        };
        const stopWatchingLoss = watchPressLoss(release);
        const fixed = isLowNearer ? high : low;
        const touch =
          event.pointerType === 'touch'
            ? {x: event.clientX, y: event.clientY, intent: 'pending' as const}
            : undefined;
        dragRef.current = {pointerId, fixed, release, touch};
        setIsDragging(true);
        event.currentTarget.setPointerCapture(event.pointerId);
        thumbInput?.focus();
        if (touch === undefined) {
          move(at, fixed);
        }
      },
      onPointerMove: (event: PointerEvent<HTMLDivElement>): void => {
        if (!isDisabled && dragRef.current?.pointerId === event.pointerId) {
          const touch = dragRef.current.touch;
          if (touch !== undefined) {
            touch.intent = readTouchIntent(touch, event.clientX, event.clientY);
            if (touch.intent !== 'horizontal') {
              return;
            }
          }
          move(readPointerValue(event.clientX), dragRef.current.fixed);
        }
      },
      onPointerUp: (event: PointerEvent<HTMLDivElement>): void => {
        const drag = dragRef.current;
        if (
          !isDisabled &&
          drag?.pointerId === event.pointerId &&
          drag.touch !== undefined &&
          readTouchIntent(drag.touch, event.clientX, event.clientY) === 'pending'
        ) {
          move(readPointerValue(event.clientX), drag.fixed);
        }
        endDrag();
      },
      onPointerCancel: endDrag
    }
  };
}

/*
 * Helpers.
 */

/** The fill runs from the left thumb to the right one, which on a reversed track are high then low. */
function computeFillVars(track: SliderTrack, [low, high]: RangeValue): CSSProperties {
  const [fillStart, fillEnd] = [computeTrackPlace(track, low), computeTrackPlace(track, high)].toSorted(
    (first, second) => first - second
  );
  return {[SLIDER_VARS.lowAt]: String(fillStart), [SLIDER_VARS.highAt]: String(fillEnd)} as CSSProperties;
}

function checkIsSamePair(first: RangeValue, second: RangeValue): boolean {
  return first[0] === second[0] && first[1] === second[1];
}
