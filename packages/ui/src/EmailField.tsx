import {Input} from 'react-aria-components';

import {FieldFrame} from '#/FieldFrame.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';

export type EmailFieldProps = TextEntryProps;

export function EmailField({placeholder, ...props}: EmailFieldProps) {
  return (
    <FieldFrame {...props} type="email">
      {className => <Input className={className} placeholder={placeholder} />}
    </FieldFrame>
  );
}
