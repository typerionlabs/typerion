import type {ReactNode} from 'react';
import {Tooltip as AriaTooltip, TooltipTrigger} from 'react-aria-components';

import {tooltip} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type TooltipProps = {label: string; children: ReactNode};

/*
 * Constants.
 */

/** Keyboard focus shows the tooltip at once. */
const TOOLTIP_DELAY_MS = 200;

const TOOLTIP_OFFSET_PX = 6;

/*
 * Components.
 */

/** Names `children`, a focusable React Aria control, on a resting mouse or keyboard focus, never a tap. */
export function Tooltip({label, children}: TooltipProps) {
  return (
    <TooltipTrigger delay={TOOLTIP_DELAY_MS}>
      {children}
      <AriaTooltip className={tooltip()} placement="bottom" offset={TOOLTIP_OFFSET_PX}>
        {label}
      </AriaTooltip>
    </TooltipTrigger>
  );
}
