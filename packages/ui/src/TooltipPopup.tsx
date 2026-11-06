import {Tooltip as AriaTooltip} from 'react-aria-components';

import {computeShortcutText} from '#/shortcuts.ts';
import type {TooltipProps} from '#/Tooltip.tsx';
import {tooltip} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

const TOOLTIP_OFFSET_PX = 6;

/*
 * Components.
 */

/** The tooltip itself, shown while its `TooltipTrigger` says so. */
export function TooltipPopup({label, shortcut}: Omit<TooltipProps, 'children'>) {
  const classes = tooltip();
  return (
    <AriaTooltip className={classes.tooltip} placement="bottom" offset={TOOLTIP_OFFSET_PX}>
      {label}
      {shortcut !== undefined && <span className={classes.shortcut}>{computeShortcutText(shortcut)}</span>}
    </AriaTooltip>
  );
}
