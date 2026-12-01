import {EARLY_PRESS_ATTRIBUTE} from '#/earlyInput.ts';
import {NativeIconButtonFace} from '#/NativeButton.tsx';
import type {NativeIconButtonProps} from '#/NativeButton.tsx';

export type IconButtonStandInProps = Omit<NativeIconButtonProps, 'id' | 'onPress'> & {
  id: string;
  earlyAction: string;
  /** Heard after hydration, beside the press its replacement adopts. */
  onPress?: () => void;
};

/** Its replacement owns adoption of the queued press, including presses made after this face hydrates. */
export function IconButtonStandIn({earlyAction, ...props}: IconButtonStandInProps) {
  return (
    <NativeIconButtonFace
      {...props}
      as="button"
      data-early-action={earlyAction}
      {...{[EARLY_PRESS_ATTRIBUTE]: ''}}
    />
  );
}
