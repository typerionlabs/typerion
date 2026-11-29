import {Input} from 'react-aria-components';

import {FieldFrame} from '#/FieldFrame.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';

export type TextFieldProps = TextEntryProps;

export function TextField({placeholder, ...props}: TextFieldProps) {
  return (
    <FieldFrame {...props}>
      {className => <Input className={className} placeholder={placeholder} />}
    </FieldFrame>
  );
}
