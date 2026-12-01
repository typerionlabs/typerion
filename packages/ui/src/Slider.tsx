import {formatControlValue} from '@typerionlabs/format/numbers';
import {useEffect, useId, useRef, useState} from 'react';
import type {ChangeEvent, CSSProperties, KeyboardEvent, PointerEvent} from 'react';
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
import {ValueBox} from '#/ValueBox.tsx';
import {controlHead, slider} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SliderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  /** Without one, the slider moves freely and an arrow key moves it a hundredth of its span. */
  step?: number;
  /** Where the author set it, which the track marks and Reset goes back to. */
  defaultValue: number;
  /** `log` spreads each order of magnitude evenly, for a span such as 0.01 to 100. */
  scale?: SliderScale;
  /** Runs from `max` at the left to `min` at the right. */
  isReversed?: boolean;
  /** Written after the value, such as `m/s²`. */
  unit?: string;
} & ControlInteraction<(value: number) => void>;

/*
 * Components.
 */

/**
 * A native range input under its name, with the value and a reset at the end of the name's row, the
 * value a box that takes a typed number. It moves from the server's markup, before the page's code
 * loads, and a move made then is adopted on hydration, given `EARLY_INPUT_SCRIPT`.
 */
export function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step,
  defaultValue,
  scale = 'linear',
  isReversed = false,
  unit,
  isDisabled = false
}: SliderProps) {
  const track: SliderTrack = {min, max, step, scale, isReversed};
  checkTrack(label, track);
  const {
    inputId,
    inputRef,
    isPressed,
    valueText,
    send,
    reset,
    onPointerDown,
    onPointerMove,
    onKeyDown,
    onNativeChange,
    clearTouch
  } = useSliderInput({track, value, defaultValue, onChange, isDisabled, unit});
  const native = computeNativeRange(track);
  const placeVars = {[SLIDER_VARS.defaultAt]: String(computeTrackPlace(track, defaultValue))};
  const classes = slider();
  const head = controlHead();
  return (
    <div className={classes.root} data-disabled={isDisabled ? '' : undefined}>
      <ControlHead
        name={
          <label className={head.name} htmlFor={inputId}>
            {label}
          </label>
        }
        end={
          <>
            <span className={classes.value}>
              <ValueBox
                id={`${inputId}-value`}
                value={value}
                name={label}
                min={min}
                max={max}
                className={classes.valueBox}
                isDisabled={isDisabled}
                onCommit={send}
              />
              {joinUnit('', unit)}
            </span>
            <ResetButton
              name={label}
              isAtDefault={value === defaultValue}
              isDisabled={isDisabled}
              onReset={reset}
            />
          </>
        }
      />
      <div className={classes.line}>
        <input
          className={classes.input}
          id={inputId}
          ref={inputRef}
          type="range"
          disabled={isDisabled}
          // A native slider runs from its max at the left when it runs right to left.
          dir={isReversed ? 'rtl' : undefined}
          min={native.min}
          max={native.max}
          step={native.step}
          value={computeNativePosition(track, value)}
          aria-valuetext={valueText}
          // The head script drops the value text of a slider moved before hydration, and
          // `useValueText` writes it back.
          suppressHydrationWarning
          data-pressed={isPressed ? '' : undefined}
          style={placeVars as CSSProperties}
          onPointerDown={onPointerDown}
          onLostPointerCapture={clearTouch}
          onPointerMove={onPointerMove}
          onKeyDown={onKeyDown}
          onChange={onNativeChange}
        />
      </div>
    </div>
  );
}

/*
 * Hooks.
 */

/**
 * Native and custom gestures share one disabled lifecycle.
 * @sideEffect Registers range input effects.
 */
function useSliderInput({
  track,
  value,
  defaultValue,
  onChange,
  isDisabled,
  unit
}: {
  track: SliderTrack;
  value: number;
  defaultValue: number;
  onChange: SliderProps['onChange'];
  isDisabled: boolean;
  unit: string | undefined;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  // A finger's drag never makes the input `:active`.
  const [isPressed, setIsPressed] = useState(false);
  // A retired touch cannot fall back to native input before its real release.
  const touchRef = useRef<number | 'retired' | undefined>(undefined);
  const touchStartRef = useRef<SliderTouch | undefined>(undefined);
  const releaseRef = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (isDisabled) {
      releaseRef.current?.();
    }
  }, [isDisabled]);
  useEffect(() => () => releaseRef.current?.(), []);
  const availability = isDisabled ? 'disabled' : 'enabled';
  const readCanAcceptNativeChange = useTouchOwnership(inputRef, availability);
  const {locale} = useLocale();
  const valueText = joinUnit(formatControlValue(value, locale), unit);
  useValueText(inputRef, valueText);
  useEarlyInput(
    inputId,
    early => {
      const position = Number(early);
      if (Number.isFinite(position)) {
        onChange?.(computeNativeValue(track, position));
      }
    },
    availability
  );
  const send = (next: number): void => {
    if (!isDisabled && next !== value) {
      onChange?.(next);
    }
  };
  const reset = (): void => {
    if (isDisabled) {
      return;
    }
    onChange?.(defaultValue);
    // Reset disables itself at its default, so focus moves to what it reset.
    inputRef.current?.focus();
  };
  const onPointerDown = (event: PointerEvent<HTMLInputElement>): void => {
    if (isDisabled) {
      return;
    }
    releaseRef.current?.();
    setIsPressed(true);
    const input = event.currentTarget;
    const release = (event?: Event): void => {
      const touch = touchRef.current;
      const isTouchLoss =
        typeof touch === 'number' && event !== undefined && !(event instanceof window.PointerEvent);
      const tapX = readTapX(touchStartRef.current, touch, event);
      if (tapX !== undefined) {
        send(computePointerValue(track, input.getBoundingClientRect(), readThumbPx(), tapX));
      }
      touchStartRef.current = undefined;
      stopWatchingLoss();
      if (!isTouchLoss) {
        window.removeEventListener('pointerup', release);
        window.removeEventListener('pointercancel', release);
        releaseRef.current = undefined;
      }
      touchRef.current = isTouchLoss ? 'retired' : undefined;
      if (typeof touch === 'number' && input.hasPointerCapture(touch)) {
        input.releasePointerCapture(touch);
      }
      setIsPressed(false);
    };
    const stopWatchingLoss = watchPressLoss(release);
    releaseRef.current = release;
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    // Native mouse input stays native. A touch waits for a horizontal drag or a released tap.
    if (event.pointerType === 'touch') {
      event.preventDefault();
      input.focus();
      input.setPointerCapture(event.pointerId);
      touchRef.current = event.pointerId;
      touchStartRef.current = {x: event.clientX, y: event.clientY, intent: 'pending'};
    }
  };
  return {
    inputId,
    inputRef,
    isPressed,
    valueText,
    send,
    reset,
    onPointerDown,
    clearTouch: (): void => {
      if (touchRef.current !== 'retired') {
        touchRef.current = undefined;
      }
    },
    onPointerMove: (event: PointerEvent<HTMLInputElement>): void => {
      const start = touchStartRef.current;
      if (!isDisabled && touchRef.current === event.pointerId && start !== undefined) {
        start.intent = readTouchIntent(start, event.clientX, event.clientY);
        if (start.intent !== 'horizontal') {
          return;
        }
        send(
          computePointerValue(
            track,
            event.currentTarget.getBoundingClientRect(),
            readThumbPx(),
            event.clientX
          )
        );
      }
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>): void => {
      if (isDisabled) {
        return;
      }
      const next = computeKeyValue(track, value, event.key);
      if (next !== undefined) {
        event.preventDefault();
        send(next);
      }
    },
    onNativeChange: (event: ChangeEvent<HTMLInputElement>): void => {
      // The custom touch drag sends its own values.
      if (!isDisabled && touchRef.current === undefined && readCanAcceptNativeChange()) {
        onChange?.(computeNativeValue(track, Number(event.currentTarget.value)));
      }
    }
  };
}

/*
 * Helpers.
 */

/** Only the original finger's release can commit a tap. Cancellation and focus loss cannot. */
function readTapX(
  start: SliderTouch | undefined,
  pointerId: number | 'retired' | undefined,
  event: Event | undefined
): number | undefined {
  if (start === undefined || !(event instanceof window.PointerEvent)) {
    return undefined;
  }
  if (event.type !== 'pointerup' || event.pointerId !== pointerId) {
    return undefined;
  }
  return readTouchIntent(start, event.clientX, event.clientY) === 'pending' ? event.clientX : undefined;
}
