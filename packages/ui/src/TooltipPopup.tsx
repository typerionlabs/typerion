import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {useContext} from 'react';
import type {ComponentProps} from 'react';
import {
  Tooltip as AriaTooltip,
  Provider,
  TooltipContext,
  TooltipTriggerStateContext
} from 'react-aria-components';

import {ShortcutHint} from '#/ShortcutHint.tsx';
import {TooltipTriggerContext} from '#/TooltipTrigger.tsx';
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
  const trigger = useContext(TooltipTriggerContext);
  if (trigger === undefined) {
    throw new Error('A tooltip shows only inside a `TooltipTrigger`, which says when it opens.');
  }
  const {state, tooltipProps} = trigger;
  const classes = tooltip({kind});
  return (
    <Provider
      values={[
        [TooltipTriggerStateContext, state],
        [TooltipContext, {...tooltipProps, triggerRef: trigger.triggerRef}]
      ]}
    >
      <AriaTooltip
        className={classes.tooltip}
        placement={placement}
        triggerRef={triggerRef}
        offset={TOOLTIP_OFFSET_PX}
        render={props => (
          <div {...props} aria-hidden="true" data-instant={state.shouldSkipAnimation || undefined} />
        )}
      >
        {label}
        {shortcut !== undefined && <ShortcutHint shortcut={shortcut} className={classes.shortcut} />}
      </AriaTooltip>
    </Provider>
  );
}
