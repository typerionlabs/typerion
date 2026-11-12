import type {HotkeyChord} from '@tanstack/react-hotkeys';
import type {ReactNode} from 'react';
import {TooltipTrigger} from 'react-aria-components';

import {TOOLTIP_DELAY_MS, useTooltipPopup} from '#/tooltipLoad.ts';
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
  return (
    <span className={tooltip().anchor} onPointerEnter={startLoad} onFocus={startLoad}>
      <TooltipTrigger delay={TOOLTIP_DELAY_MS} isDisabled={isDisabled}>
        {children}
        {Popup !== undefined && <Popup label={label} shortcut={shortcut} kind="name" />}
      </TooltipTrigger>
    </span>
  );
}
