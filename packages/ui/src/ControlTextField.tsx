import type {ReactNode} from 'react';
import {Input, Label, TextArea} from 'react-aria-components';

import {ControlHead} from '#/ControlHead.tsx';
import {FieldFrame} from '#/FieldFrame.tsx';
import type {TextEntryProps} from '#/types/textFields.ts';
import {controlHead} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/** An author's line of text: a `TextField` under its control's label row. */
export function ControlTextField({placeholder, ...props}: Omit<TextEntryProps, 'labelPlacement'>) {
  return (
    <ControlFrame {...props}>
      {className => <Input className={className} placeholder={placeholder} />}
    </ControlFrame>
  );
}

/** An author's few lines of text: a `TextAreaField` under its control's label row. */
export function ControlTextAreaField({
  placeholder,
  rows,
  ...props
}: Omit<TextEntryProps, 'labelPlacement'> & {rows?: number}) {
  return (
    <ControlFrame {...props}>
      {className => <TextArea className={className} rows={rows} placeholder={placeholder} />}
    </ControlFrame>
  );
}

function ControlFrame(
  props: Omit<TextEntryProps, 'labelPlacement' | 'placeholder'> & {children: (className: string) => ReactNode}
) {
  const head = controlHead();
  return (
    <FieldFrame
      {...props}
      frameClassName={head.stack}
      head={<ControlHead name={<Label className={head.name}>{props.label}</Label>} />}
    />
  );
}
