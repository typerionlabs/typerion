import {useId} from 'react';
import {Group, Label} from 'react-aria-components';

import {ValueBox} from '#/ValueBox.tsx';
import {numberField} from '#styled-system/recipes/index.js';

/** A required number keeps unfinished typing until Enter or blur, then commits within its bounds. */
export function ExactNumberField({
  label,
  value,
  minValue,
  maxValue,
  onChange,
  isDisabled = false
}: {
  label: string;
  value: number;
  minValue?: number;
  maxValue?: number;
  onChange: (value: number) => void;
  isDisabled?: boolean;
}) {
  const inputId = useId();
  const labelId = useId();
  const classes = numberField();
  return (
    <Group className={classes.root} aria-labelledby={labelId} data-disabled={isDisabled ? '' : undefined}>
      <Label id={labelId} htmlFor={inputId} className={classes.label}>
        {label}
      </Label>
      <ValueBox
        id={inputId}
        name={label}
        value={value}
        min={minValue ?? -Infinity}
        max={maxValue ?? Infinity}
        className={classes.input}
        isDisabled={isDisabled}
        onCommit={onChange}
      />
    </Group>
  );
}
