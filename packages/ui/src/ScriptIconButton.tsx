import {NativeIconButtonFace} from '#/NativeButton.tsx';
import type {NativeIconButtonProps} from '#/NativeButton.tsx';

export type ScriptIconButtonProps = Omit<NativeIconButtonProps, 'onPress'> & {onPress?: () => void};

/** A bootstrap script owns early presses. React handles only presses made after hydration. */
export function ScriptIconButton(props: ScriptIconButtonProps) {
  return <NativeIconButtonFace {...props} as="button" />;
}
