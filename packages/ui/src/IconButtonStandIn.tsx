import {EARLY_PRESS_ATTRIBUTE} from '#/earlyInput.ts';
import {NativeIconButtonFace} from '#/NativeButton.tsx';
import type {NativeIconButtonProps} from '#/NativeButton.tsx';

/*
 * Types.
 */

export type IconButtonStandInProps = Omit<NativeIconButtonProps, 'id' | 'onPress' | 'ref'> & {
  id: string;
  earlyAction: string;
  /** Heard after hydration, beside the press its replacement adopts. */
  onPress?: () => void;
};

/*
 * Components.
 */

/**
 * Its replacement owns adoption of the queued press, including presses made after this face hydrates,
 * and takes the focus this face had when it goes.
 */
export function IconButtonStandIn({earlyAction, ...props}: IconButtonStandInProps) {
  const attachStandIn = (standIn: HTMLButtonElement | null): (() => void) | undefined => {
    if (standIn === null) {
      return undefined;
    }
    return () => handOffFocus(standIn, earlyAction);
  };
  return (
    <NativeIconButtonFace
      {...props}
      as="button"
      data-early-action={earlyAction}
      {...{[EARLY_PRESS_ATTRIBUTE]: ''}}
      ref={attachStandIn}
    />
  );
}

/*
 * Helpers.
 */

/**
 * A stand-in removed while it has focus would drop that focus to the page, and a keyboard user's next key
 * with it. Its replacement, which keeps its id or its early action, takes the focus instead.
 * @sideEffect Focuses the replacement once the stand-in is gone.
 */
function handOffFocus(standIn: HTMLButtonElement, earlyAction: string): void {
  const page = standIn.ownerDocument;
  // Ref cleanup runs before removal, while the stand-in can still own focus.
  if (page.activeElement !== standIn) {
    return;
  }
  queueMicrotask(() => {
    if (page.activeElement !== null && page.activeElement !== page.body) {
      return;
    }
    const replacement =
      page.getElementById(standIn.id) ??
      page.querySelector(`button[data-early-action="${CSS.escape(earlyAction)}"]`);
    if (replacement instanceof HTMLElement && replacement !== standIn) {
      replacement.focus({preventScroll: true});
    }
  });
}
