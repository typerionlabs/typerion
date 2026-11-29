import {TextArea} from 'react-aria-components';

import {FieldFrame} from '#/FieldFrame.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';

export type TextAreaFieldProps = TextEntryProps & {rows?: number};

export function TextAreaField({rows, placeholder, ...props}: TextAreaFieldProps) {
  return (
    <FieldFrame {...props}>
      {className => <TextArea className={className} rows={rows} placeholder={placeholder} />}
    </FieldFrame>
  );
}
