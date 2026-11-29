import {Input} from 'react-aria-components';

import {FieldFrame} from '#/FieldFrame.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';

export type PasswordFieldProps = TextEntryProps;

export function PasswordField({placeholder, ...props}: PasswordFieldProps) {
  return (
    <FieldFrame {...props} type="password">
      {className => <Input className={className} placeholder={placeholder} />}
    </FieldFrame>
  );
}
