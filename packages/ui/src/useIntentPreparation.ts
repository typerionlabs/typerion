import {useEffect, useEffectEvent} from 'react';

const IDLE_FALLBACK_MS = 1000;

/** @sideEffect Prepares a surface on intent or idle after paint, canceling scheduled work on unmount. */
export function useIntentPreparation(prepare: (() => void) | undefined) {
  const prepareIdle = useEffectEvent(() => prepare?.());
  const hasPreparation = prepare !== undefined;
  useEffect(() => {
    if (!hasPreparation) {
      return;
    }
    const lifetime = new AbortController();
    const paint = requestAnimationFrame(() => {
      const afterPaint = requestAnimationFrame(() => {
        if (typeof window.requestIdleCallback === 'function') {
          const idle = window.requestIdleCallback(() => prepareIdle());
          lifetime.signal.addEventListener('abort', () => window.cancelIdleCallback(idle), {once: true});
          return;
        }
        const idle = window.setTimeout(() => prepareIdle(), IDLE_FALLBACK_MS);
        lifetime.signal.addEventListener('abort', () => window.clearTimeout(idle), {once: true});
      });
      lifetime.signal.addEventListener('abort', () => cancelAnimationFrame(afterPaint), {once: true});
    });
    return () => {
      cancelAnimationFrame(paint);
      lifetime.abort();
    };
  }, [hasPreparation]);
  return {onPointerEnter: prepare, onFocus: prepare, onTouchStart: prepare};
}
