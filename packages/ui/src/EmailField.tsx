import {FieldFrame} from '#/FieldFrame.tsx';
import {TextInput} from '#/TextInput.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';

export type EmailFieldProps = TextEntryProps;

export function EmailField({placeholder, ...props}: EmailFieldProps) {
  return (
    <FieldFrame {...props} type="email">
      {className => <TextInput className={className} placeholder={placeholder} />}
    </FieldFrame>
  );
}
