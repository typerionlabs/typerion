import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {useContext} from 'react';
import type {ComponentProps} from 'react';
import {Tooltip as AriaTooltip, TooltipTriggerStateContext} from 'react-aria-components';

import {ShortcutHint} from '#/ShortcutHint.tsx';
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
  kind,
  triggerRef,
  placement = 'bottom'
}: Required<TooltipVariant> & {label: string; shortcut?: HotkeyChord} & Pick<
    ComponentProps<typeof AriaTooltip>,
    'triggerRef' | 'placement'
  >) {
  const state = useContext(TooltipTriggerStateContext);
  const classes = tooltip({kind});
  return (
    <AriaTooltip
      className={classes.tooltip}
      placement={placement}
      triggerRef={triggerRef}
      offset={TOOLTIP_OFFSET_PX}
      render={props => (
        <div {...props} aria-hidden="true" data-instant={state?.shouldSkipAnimation || undefined} />
      )}
    >
      {label}
      {shortcut !== undefined && <ShortcutHint shortcut={shortcut} className={classes.shortcut} />}
    </AriaTooltip>
  );
}
