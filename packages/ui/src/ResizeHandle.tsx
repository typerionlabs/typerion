import {useEffect, useRef} from 'react';
import type {KeyboardEvent, PointerEvent} from 'react';
import {Separator} from 'react-aria-components';

import {resizeHandle} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ResizeHandleProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  controls: string;
  /** Pointer moves include overshoot, so the owner can choose whether to snap closed. */
  onResize: (value: number, source: 'pointer' | 'keyboard') => void;
};

/*
 * Components.
 */

/** A keyboard-adjustable vertical separator. Its owner positions it on a column's edge. */
export function ResizeHandle({label, value, min, max, step, controls, onResize}: ResizeHandleProps) {
  const releaseRef = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => releaseRef.current?.(), []);
  const onPointerDown = (event: PointerEvent<HTMLElement>): void => {
    if (event.button !== 0 || event.pointerType === 'touch' || !window.matchMedia('(hover: hover)').matches) {
      return;
    }
    event.preventDefault();
    releaseRef.current?.();
    const target = event.currentTarget;
    const start = event.clientX;
    const pointerId = event.pointerId;
    const body = document.body;
    const previousUserSelect = body.style.userSelect;
    const previousCursor = body.style.cursor;
    body.style.userSelect = 'none';
    body.style.cursor = 'col-resize';
    target.setPointerCapture(pointerId);
    const move = (next: globalThis.PointerEvent): void => {
      if (next.pointerId === pointerId) {
        next.preventDefault();
        onResize(value + next.clientX - start, 'pointer');
      }
    };
    const release = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      target.removeEventListener('lostpointercapture', release);
      if (target.hasPointerCapture(pointerId)) {
        target.releasePointerCapture(pointerId);
      }
      body.style.userSelect = previousUserSelect;
      body.style.cursor = previousCursor;
      releaseRef.current = undefined;
    };
    releaseRef.current = release;
    window.addEventListener('pointermove', move, {passive: false});
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    target.addEventListener('lostpointercapture', release);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const next = computeKeyWidth(event.key, value, step, min, max);
    if (next !== undefined) {
      event.preventDefault();
      onResize(Math.min(max, Math.max(min, next)), 'keyboard');
    }
  };
  return (
    <Separator
      orientation="vertical"
      aria-label={label}
      className={resizeHandle()}
      render={props => (
        <div
          {...props}
          tabIndex={0}
          aria-controls={controls}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={`${value} pixels`}
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
        />
      )}
    />
  );
}

/*
 * Helpers.
 */

function computeKeyWidth(
  key: string,
  value: number,
  step: number,
  min: number,
  max: number
): number | undefined {
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return value - step;
    case 'ArrowRight':
    case 'ArrowUp':
      return value + step;
    case 'Home':
      return min;
    case 'End':
      return max;
    default:
      return undefined;
  }
}
