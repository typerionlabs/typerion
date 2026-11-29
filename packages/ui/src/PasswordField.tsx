import {FieldFrame} from '#/FieldFrame.tsx';
import {TextInput} from '#/TextInput.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';

export type PasswordFieldProps = TextEntryProps;

export function PasswordField({placeholder, ...props}: PasswordFieldProps) {
  return (
    <FieldFrame {...props} type="password">
      {className => <TextInput className={className} placeholder={placeholder} />}
    </FieldFrame>
  );
}
