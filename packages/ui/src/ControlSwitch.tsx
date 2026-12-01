import {Switch as AriaSwitch} from 'react-aria-components';

import {controlHead, switchControl} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/**
 * An author's on and off setting: a `Switch` drawn as its control's label row, its name where every
 * control's name sits and its toggle at the row's end.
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
  const head = controlHead();
  const classes = switchControl();
  return (
    <AriaSwitch className={head.toggle} isSelected={isSelected} onChange={onChange}>
      <span className={head.name}>{label}</span>
      <span className={classes.track}>
        <span className={classes.thumb} />
      </span>
    </AriaSwitch>
  );
}
