import {useContext, useEffect, useRef} from 'react';
import type {ReactNode} from 'react';
import {
  Dialog,
  DialogTrigger,
  OverlayTriggerStateContext,
  Popover as AriaPopover,
  PopoverContext,
  useContextProps
} from 'react-aria-components';
import type {DialogTriggerProps, PopoverProps as AriaPopoverProps} from 'react-aria-components';

import {INITIAL_OVERLAY_FOCUS} from '#/overlayFocusMarker.ts';
import {useSheetTriggerState} from '#/sheetEntry.ts';
import {POPOVER_EDGE_PX} from '#/theme/popoverEdge.ts';
import {popover} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/**
 * Uncontrolled inside a `PopoverTrigger`. Outside one, `isOpen`, `onOpenChange` and `triggerRef` open it
 * beside another control, such as a menu's button, the way `Menu` takes them.
 */
export type PopoverProps = Pick<
  AriaPopoverProps,
  'placement' | 'isOpen' | 'onOpenChange' | 'triggerRef' | 'isNonModal'
> & {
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
 * a press outside closes it. By default, the press that closes it does nothing else.
 */
export function Popover({
  label,
  placement,
  isOpen,
  onOpenChange,
  triggerRef,
  isNonModal,
  fit,
  children
}: PopoverProps) {
  const classes = popover({fit});
  const state = useContext(OverlayTriggerStateContext);
  const [overlay, ref] = useContextProps<AriaPopoverProps, AriaPopoverProps, HTMLElement>(
    {placement, isOpen, onOpenChange, triggerRef, isNonModal},
    useRef<HTMLElement>(null),
    PopoverContext
  );
  useEffect(() => {
    if (!isNonModal || !(isOpen ?? state?.isOpen)) {
      return;
    }
    // React Aria's non-modal mode closes on blur, but a press on plain text does not move focus.
    const dismiss = (event: PointerEvent): void => {
      const target = event.target;
      if (
        !(target instanceof Node) ||
        ref.current?.contains(target) ||
        overlay.triggerRef?.current?.contains(target)
      ) {
        return;
      }
      if (onOpenChange === undefined) {
        state?.close();
      } else {
        onOpenChange(false);
      }
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active !== null && active !== document.body && !active.hasAttribute(INITIAL_OVERLAY_FOCUS)) {
          return;
        }
        const trigger = overlay.triggerRef?.current;
        if (trigger instanceof HTMLElement) {
          trigger.focus({preventScroll: true});
        }
      });
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [isNonModal, isOpen, state, ref, overlay.triggerRef, onOpenChange]);
  // A named layout wrapper adds content outside the inner dialog's accessible landmark.
  return (
    <AriaPopover
      {...overlay}
      ref={ref}
      className={classes.popover}
      containerPadding={POPOVER_EDGE_PX}
      render={props => <div {...props} aria-labelledby={undefined} />}
    >
      <Dialog className={classes.dialog} aria-label={label}>
        {children}
      </Dialog>
    </AriaPopover>
  );
}

/** Opens its `Popover` from the press of its first child, a React Aria control such as a `Button`. */
export function PopoverTrigger(props: DialogTriggerProps) {
  const state = useSheetTriggerState(props);
  return <DialogTrigger {...props} {...state} />;
}
