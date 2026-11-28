import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {Tooltip as AriaTooltip} from 'react-aria-components';

import {KeyboardShortcut} from '#/KeyboardShortcut.tsx';
import {tooltip} from '#styled-system/recipes/index.js';
import type {TooltipVariant} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

const TOOLTIP_OFFSET_PX = 6;

/*
 * Components.
 */

/** A visual copy of the trigger's accessible name or description, never a second announcement. */
export function TooltipPopup({
  label,
  shortcut,
  kind
}: Required<TooltipVariant> & {label: string; shortcut?: HotkeyChord}) {
  const classes = tooltip({kind});
  return (
    <AriaTooltip
      className={classes.tooltip}
      placement="bottom"
      offset={TOOLTIP_OFFSET_PX}
      render={props => <div {...props} aria-hidden="true" />}
    >
      {label}
      {shortcut !== undefined && <KeyboardShortcut shortcut={shortcut} className={classes.shortcut} />}
    </AriaTooltip>
  );
}
