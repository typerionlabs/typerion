import {useId} from 'react';
import {Switch as AriaSwitch} from 'react-aria-components';

import {useEarlyInput} from '#/earlyInput.ts';
import {controlHead, switchControl} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/**
 * An author's on and off setting: a `Switch` drawn as its control's label row, its name where every
 * control's name sits and its toggle at the row's end. A flip before hydration is adopted with
 * `EARLY_INPUT_SCRIPT`.
 */
export function ControlSwitch({
  label,
  isSelected,
  onChange
}: {
  label: string;
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
}) {
  const inputId = useId();
  useEarlyInput(inputId, early => {
    const isFlipped = early === 'true';
    if (isFlipped !== isSelected) {
      onChange(isFlipped);
    }
  });
  const head = controlHead();
  const classes = switchControl();
  return (
    <AriaSwitch id={inputId} className={head.toggle} isSelected={isSelected} onChange={onChange}>
      <span className={head.name}>{label}</span>
      <span className={classes.track}>
        <span className={classes.thumb} />
      </span>
    </AriaSwitch>
  );
}
