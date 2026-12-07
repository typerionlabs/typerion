import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {useContext, useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {flushSync} from 'react-dom';

import {useMediaQuery} from '#/lib/mediaQuery.ts';
import {INITIAL_OVERLAY_FOCUS} from '#/overlayFocusMarker.ts';
import {TOOLTIP_CLOSE_DELAY_MS, TOOLTIP_DELAY_MS, useTooltipPopup} from '#/tooltipLoad.ts';
import {TooltipTrigger, TooltipTriggerContext} from '#/TooltipTrigger.tsx';
import {tooltip} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type TooltipProps = {
  label: string;
  /** The key that does it too, which the tooltip writes as this computer does. */
  shortcut?: HotkeyChord;
  /** Holds the tooltip back while the control's visible label already says what it names. */
  isDisabled?: boolean;
  children: ReactNode;
};

/*
 * Components.
 */

/**
 * Names `children`, a focusable React Aria control, on a resting mouse or keyboard focus, never a tap.
 * React Aria's tooltip loads as a pointer or focus first reaches the control.
 */
export function Tooltip({label, shortcut, isDisabled, children}: TooltipProps) {
  const {Popup, startLoad} = useTooltipPopup();
  const anchor = useRef<HTMLSpanElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const canHover = useMediaQuery('(hover: hover)');
  return (
    <span
      ref={anchor}
      className={tooltip().anchor}
      onPointerEnter={() => {
        anchor.current?.querySelector(`[${INITIAL_OVERLAY_FOCUS}]`)?.removeAttribute(INITIAL_OVERLAY_FOCUS);
        startLoad();
      }}
      onFocus={startLoad}
    >
      <TooltipTrigger
        delay={TOOLTIP_DELAY_MS}
        closeDelay={TOOLTIP_CLOSE_DELAY_MS}
        isDisabled={isDisabled}
        trigger={canHover ? undefined : 'focus'}
        isOpen={isOpen}
        onOpenChange={isNextOpen => {
          // The browser retains an early tap that React Aria's cold focus tracking has not seen.
          setIsOpen(
            isNextOpen &&
              anchor.current?.querySelector(`[${INITIAL_OVERLAY_FOCUS}]`) === null &&
              (canHover || Boolean(anchor.current?.querySelector(':focus-visible')))
          );
        }}
      >
        {children}
        <TooltipEscape />
        {Popup !== undefined && <Popup label={label} shortcut={shortcut} kind="name" />}
      </TooltipTrigger>
    </span>
  );
}

/**
 * React Aria consumes Escape at document capture. Close the tooltip before that listener so the same
 * key can still dismiss the enclosing panel or dialog.
 */
export function TooltipEscape() {
  const state = useContext(TooltipTriggerContext)?.state;
  useEffect(() => {
    if (state === undefined || !state.isOpen) {
      return undefined;
    }
    const dismiss = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        flushSync(() => state.close(true));
      }
    };
    window.addEventListener('keydown', dismiss, true);
    return () => window.removeEventListener('keydown', dismiss, true);
  }, [state]);
  return null;
}
