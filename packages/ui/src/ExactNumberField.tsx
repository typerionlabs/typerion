import {useId} from 'react';
import {Group, Label} from 'react-aria-components';

import {ControlHead} from '#/ControlHead.tsx';
import {ValueBox} from '#/ValueBox.tsx';
import {controlHead, textField} from '#styled-system/recipes/index.js';

/**
 * A required number under its label row, in the box a text field draws. It keeps unfinished typing
 * until Enter or blur, then commits within its bounds.
 */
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
  const head = controlHead();
  return (
    <Group className={head.stack} aria-labelledby={labelId} data-disabled={isDisabled ? '' : undefined}>
      <ControlHead
        name={
          <Label id={labelId} htmlFor={inputId} className={head.name}>
            {label}
          </Label>
        }
      />
      <ValueBox
        id={inputId}
        name={label}
        value={value}
        min={minValue ?? -Infinity}
        max={maxValue ?? Infinity}
        className={textField().input}
        isDisabled={isDisabled}
        onCommit={onChange}
      />
    </Group>
  );
}
