import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {Tooltip as AriaTooltip} from 'react-aria-components';

import {computeShortcutText} from '#/shortcuts.ts';
import {tooltip} from '#styled-system/recipes/index.js';
import type {TooltipVariant} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

const TOOLTIP_OFFSET_PX = 6;

/*
 * Components.
 */

/** The tooltip itself, shown while its `TooltipTrigger` says so. */
export function TooltipPopup({
  label,
  shortcut,
  kind
}: Required<TooltipVariant> & {label: string; shortcut?: HotkeyChord}) {
  const classes = tooltip({kind});
  return (
    <AriaTooltip className={classes.tooltip} placement="bottom" offset={TOOLTIP_OFFSET_PX}>
      {label}
      {shortcut !== undefined && <span className={classes.shortcut}>{computeShortcutText(shortcut)}</span>}
    </AriaTooltip>
  );
}
