import {useId} from 'react';
import {FieldError, Label, Text, TextField as AriaTextField} from 'react-aria-components';

import {useEarlyInput} from '#/earlyInput.ts';
import {TextArea} from '#/TextArea.tsx';
import {TextInput} from '#/TextInput.tsx';
import {textField} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type TextFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** What the browser may fill in, such as `email`, or `off` for a value only this field knows. */
  autoComplete: string;
  type?: 'text' | 'email' | 'password';
  rows?: number;
  description?: string;
  /** What's wrong with the value, shown in the description's place and announced. */
  problem?: string;
  isRequired?: boolean;
  minLength?: number;
  name?: string;
  /** A hint of what to type, shown while the field is empty. Never the field's only name. */
  placeholder?: string;
  isDisabled?: boolean;
  /** Shows a value to read, select and copy, in the tab order, which typing never changes. */
  isReadOnly?: boolean;
};

/*
 * Components.
 */

export function TextField({
  label,
  type = 'text',
  rows,
  description,
  problem,
  isRequired = false,
  placeholder,
  ...props
}: TextFieldProps) {
  const classes = textField();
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
      className={classes.root}
      type={type}
      isRequired={isRequired}
      // Unset while there's no problem, so the browser's own checks can still mark it invalid.
      isInvalid={isInvalid ? true : undefined}
      validationBehavior="native"
    >
      <Label className={classes.label}>{label}</Label>
      {rows === undefined ? (
        <TextInput placeholder={placeholder} />
      ) : (
        <TextArea rows={rows} placeholder={placeholder} />
      )}
      {description !== undefined && !isInvalid && (
        <Text slot="description" className={classes.description}>
          {description}
        </Text>
      )}
      <FieldError className={classes.problem}>{problem}</FieldError>
    </AriaTextField>
  );
}
