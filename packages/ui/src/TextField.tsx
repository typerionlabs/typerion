import {FieldFrame} from '#/FieldFrame.tsx';
import {TextInput} from '#/TextInput.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';

export type TextFieldProps = TextEntryProps;

export function TextField({placeholder, ...props}: TextFieldProps) {
  return (
    <FieldFrame {...props}>
      {className => <TextInput className={className} placeholder={placeholder} />}
    </FieldFrame>
  );
}
