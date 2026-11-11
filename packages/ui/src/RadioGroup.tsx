import type {ReactNode} from 'react';
import {Label, Radio as AriaRadio, RadioGroup as AriaRadioGroup} from 'react-aria-components';

import {checkbox, radioGroup} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type RadioGroupProps = {
  label: string;
  /** The picked option's value, or `undefined` while none is picked. */
  value: string | undefined;
  onChange: (value: string) => void;
  /** The group's name for a screen reader alone, where its options say what they pick. */
  isLabelHidden?: boolean;
  isDisabled?: boolean;
  isReadOnly?: boolean;
  /** Its `Radio`s, anywhere inside, as one in each row of a table. */
  children: ReactNode;
};

export type RadioProps = {
  value: string;
  isDisabled?: boolean;
  /** The label names the radio for a screen reader without showing, where what it picks is beside it. */
  isLabelHidden?: boolean;
  children: ReactNode;
};

/*
 * Components.
 */

/** One pick among options. Tab reaches the picked option alone, and the arrow keys move the pick. */
export function RadioGroup({
  label,
  value,
  onChange,
  isLabelHidden = false,
  isDisabled = false,
  isReadOnly = false,
  children
}: RadioGroupProps) {
  const classes = radioGroup({labelVisibility: isLabelHidden ? 'hidden' : 'shown'});
  return (
    <AriaRadioGroup
      className={classes.root}
      // React Aria holds `null` for no pick.
      value={value ?? null}
      isDisabled={isDisabled}
      isReadOnly={isReadOnly}
      onChange={onChange}
    >
      <Label className={classes.label}>{label}</Label>
      {children}
    </AriaRadioGroup>
  );
}

/** One option of its `RadioGroup`, drawn as a checkbox's box made round, with a dot for its pick. */
export function Radio({value, isDisabled = false, isLabelHidden = false, children}: RadioProps) {
  const classes = checkbox({shape: 'round', labelVisibility: isLabelHidden ? 'hidden' : 'shown'});
  return (
    <AriaRadio className={classes.root} value={value} isDisabled={isDisabled}>
      <span className={classes.box}>
        <span className={classes.mark} />
      </span>
      <span className={classes.label}>{children}</span>
    </AriaRadio>
  );
}
