import {useId} from 'react';
import type {ReactNode} from 'react';
import {FieldError, Label, Text, TextField as AriaTextField} from 'react-aria-components';

import {useEarlyInput} from '#/earlyInput.ts';
import type {TextEntryProps} from '#/types/textFields.ts';
import {textField} from '#styled-system/recipes/index.js';

/**
 * Shares label associations, native validation and pre-hydration input adoption across text entries.
 * A text entry with a label of its own passes it as `head`, which holds a React Aria `Label`, with the
 * frame's class as `frameClassName`.
 */
export function FieldFrame({
  label,
  labelPlacement = 'above',
  type = 'text',
  description,
  problem,
  isRequired = false,
  head,
  frameClassName,
  children,
  ...props
}: Omit<TextEntryProps, 'placeholder'> & {
  type?: 'text' | 'email' | 'password';
  head?: ReactNode;
  frameClassName?: string;
  children: (className: string) => ReactNode;
}) {
  const classes = textField({labelPlacement});
  const inputId = useId();
  useEarlyInput(
    inputId,
    earlyValue => {
      if (earlyValue !== props.value) {
        props.onChange(earlyValue);
      }
    },
    props.isDisabled ? 'disabled' : 'enabled'
  );
  const isInvalid = problem !== undefined;
  return (
    <AriaTextField
      {...props}
      id={inputId}
      className={frameClassName ?? classes.root}
      type={type}
      isRequired={isRequired}
      // Unset while there's no problem, so the browser's own checks can still mark it invalid.
      isInvalid={isInvalid ? true : undefined}
      validationBehavior="native"
    >
      {head ?? <Label className={classes.label}>{label}</Label>}
      {children(classes.input)}
      {description !== undefined && !isInvalid && (
        <Text slot="description" className={classes.description}>
          {description}
        </Text>
      )}
      <FieldError className={classes.problem}>{problem}</FieldError>
    </AriaTextField>
  );
}
