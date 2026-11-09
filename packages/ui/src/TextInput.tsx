import type {ComponentProps} from 'react';
import {Input} from 'react-aria-components';

import {cx} from '#styled-system/css/index.js';
import {textField} from '#styled-system/recipes/index.js';

/** A bare editing surface for composites that already provide their own accessible name. */
export function TextInput({
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, 'className'> & {className?: string}) {
  return <Input {...props} className={cx(textField().input, className)} />;
}
