import {Input, Label, NumberField as AriaNumberField} from 'react-aria-components';

import {numberField} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type NumberFieldProps = {
  label: string;
  /** `undefined` while the field is empty. */
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  minValue?: number;
  maxValue?: number;
  step?: number;
  isDisabled?: boolean;
};

/*
 * Components.
 */

/** An empty field is a number not given, such as a range's open end. */
export function NumberField({label, value, onChange, isDisabled = false, ...props}: NumberFieldProps) {
  const classes = numberField();
  return (
    <AriaNumberField
      {...props}
      className={classes.root}
      // React Aria says empty with `NaN`.
      value={value ?? Number.NaN}
      onChange={next => onChange(Number.isNaN(next) ? undefined : next)}
      isDisabled={isDisabled}
    >
      <Label className={classes.label}>{label}</Label>
      <Input className={classes.input} />
    </AriaNumberField>
  );
}
