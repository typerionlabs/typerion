import {formatControlValue} from '@typerionlabs/format/numbers';
import {useId, useRef, useState} from 'react';
import type {CSSProperties} from 'react';
import {useLocale} from 'react-aria-components';

import {useEarlyInput} from '#/earlyInput.ts';
import {joinUnit} from '#/numberText.ts';
import {ResetButton} from '#/ResetButton.tsx';
import {readThumbPx, useValueText} from '#/sliderInput.ts';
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
import {ValueBox} from '#/ValueBox.tsx';
import {slider} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SliderProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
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
};

/*
 * Components.
 */

/**
 * A native range input under its name, with the value beside the name as a box that takes a typed
 * number, and a reset. It moves from the server's markup, before the page's code loads, and a move made
 * then is adopted on hydration, given `EARLY_INPUT_SCRIPT`.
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
  unit
}: SliderProps) {
  const track: SliderTrack = {min, max, step, scale, isReversed};
  checkTrack(label, track);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  // Whether a pointer holds the thumb, which rings it. A finger's drag never makes the input `:active`.
  const [isPressed, setIsPressed] = useState(false);
  // The finger whose drag the slider follows itself, while it's down.
  const touchRef = useRef<number | undefined>(undefined);
  const {locale} = useLocale();
  const valueText = joinUnit(formatControlValue(value, locale), unit);
  useValueText(inputRef, valueText);
  useEarlyInput(inputId, early => {
    const position = Number(early);
    if (Number.isFinite(position)) {
      onChange(computeNativeValue(track, position));
    }
  });
  const send = (next: number): void => {
    if (next !== value) {
      onChange(next);
    }
  };
  const native = computeNativeRange(track);
  const placeVars = {[SLIDER_VARS.defaultAt]: String(computeTrackPlace(track, defaultValue))};
  const classes = slider();
  return (
    <div className={classes.root}>
      <label className={classes.label} htmlFor={inputId}>
        {label}
      </label>
      <span className={classes.value}>
        <ValueBox
          id={`${inputId}-value`}
          value={value}
          name={label}
          min={min}
          max={max}
          className={classes.valueBox}
          onCommit={send}
        />
        {joinUnit('', unit)}
      </span>
      <div className={classes.line}>
        <input
          className={classes.input}
          id={inputId}
          ref={inputRef}
          type="range"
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
          onPointerDown={event => {
            setIsPressed(true);
            // Wherever the pointer lets go, which may be past the slider's end.
            const release = (): void => setIsPressed(false);
            window.addEventListener('pointerup', release, {once: true});
            window.addEventListener('pointercancel', release, {once: true});
            // A browser lets a finger's drag go once it drifts up or down, so the slider follows the
            // finger itself for as long as it's down.
            if (event.pointerType === 'touch') {
              event.currentTarget.setPointerCapture(event.pointerId);
              touchRef.current = event.pointerId;
            }
          }}
          onLostPointerCapture={() => {
            touchRef.current = undefined;
          }}
          onPointerMove={event => {
            if (touchRef.current === event.pointerId) {
              send(
                computePointerValue(
                  track,
                  event.currentTarget.getBoundingClientRect(),
                  readThumbPx(),
                  event.clientX
                )
              );
            }
          }}
          onKeyDown={event => {
            const next = computeKeyValue(track, value, event.key);
            if (next !== undefined) {
              event.preventDefault();
              send(next);
            }
          }}
          onChange={event => {
            // A finger's drag is the slider's own, so the native input's changes in it would send the
            // same values twice.
            if (touchRef.current === undefined) {
              onChange(computeNativeValue(track, Number(event.currentTarget.value)));
            }
          }}
        />
        <ResetButton
          name={label}
          isAtDefault={value === defaultValue}
          className={classes.reset}
          onReset={() => {
            onChange(defaultValue);
            // The reset disables itself once the value is back, so focus moves to what it reset.
            inputRef.current?.focus();
          }}
        />
      </div>
    </div>
  );
}
