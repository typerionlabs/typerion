import type {ReactNode} from 'react';
import {Switch as AriaSwitch} from 'react-aria-components';

import {switchControl} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SwitchProps = {
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
  isDisabled?: boolean;
  /** The id of what says what the setting does. */
  'aria-describedby'?: string;
  children: ReactNode;
};

/*
 * Components.
 */

/** A setting that's on or off and takes effect at once. */
export function Switch({isSelected, onChange, isDisabled = false, children, ...props}: SwitchProps) {
  const classes = switchControl();
  return (
    <AriaSwitch
      {...props}
      className={classes.root}
      isSelected={isSelected}
      isDisabled={isDisabled}
      onChange={onChange}
    >
      {children}
      <span className={classes.track}>
        <span className={classes.thumb} />
      </span>
    </AriaSwitch>
  );
}
