import type {ComponentProps} from 'react';
import {TextArea as AriaTextArea} from 'react-aria-components';

import {cx} from '#styled-system/css/index.js';
import {textField} from '#styled-system/recipes/index.js';

/** Composites provide their own name while retaining real multiline values, caret and native events. */
export function TextArea({
  className,
  ...props
}: Omit<ComponentProps<typeof AriaTextArea>, 'className'> & {className?: string}) {
  return <AriaTextArea {...props} className={cx(textField().input, className)} />;
}
