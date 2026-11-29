import {FieldFrame} from '#/FieldFrame.tsx';
import {TextArea} from '#/TextArea.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';

export type TextAreaFieldProps = TextEntryProps & {rows?: number};

export function TextAreaField({rows, placeholder, ...props}: TextAreaFieldProps) {
  return (
    <FieldFrame {...props}>
      {className => <TextArea className={className} rows={rows} placeholder={placeholder} />}
    </FieldFrame>
  );
}
