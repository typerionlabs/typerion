import type {ReactNode} from 'react';
import {Dialog, DialogTrigger, Popover as AriaPopover} from 'react-aria-components';
import type {DialogTriggerProps, PopoverProps as AriaPopoverProps} from 'react-aria-components';

import {POPOVER_EDGE_PX} from '#/theme/popoverEdge.ts';
import {popover} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/**
 * Uncontrolled inside a `PopoverTrigger`. Outside one, `isOpen`, `onOpenChange` and `triggerRef` open it
 * beside another control, such as a menu's button, the way `Menu` takes them.
 */
export type PopoverProps = Pick<AriaPopoverProps, 'placement' | 'isOpen' | 'onOpenChange' | 'triggerRef'> & {
  /** What a screen reader calls the popover as focus moves into it. */
  label: string;
  /** `snug` for content with room of its own, such as a calendar's days. */
  fit?: 'roomy' | 'snug';
  children: ReactNode;
};

/*
 * Components.
 */

/**
 * Content that opens beside its trigger, such as a picker or a card. Focus moves into it, and Escape or
 * a press outside closes it. The press that closes it does nothing else.
 */
export function Popover({label, placement, isOpen, onOpenChange, triggerRef, fit, children}: PopoverProps) {
  const classes = popover({fit});
  return (
    <AriaPopover
      className={classes.popover}
      placement={placement}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      triggerRef={triggerRef}
      containerPadding={POPOVER_EDGE_PX}
    >
      <Dialog className={classes.dialog} aria-label={label}>
        {children}
      </Dialog>
    </AriaPopover>
  );
}

/** Opens its `Popover` from the press of its first child, a React Aria control such as a `Button`. */
export function PopoverTrigger(props: DialogTriggerProps) {
  return <DialogTrigger {...props} />;
}
