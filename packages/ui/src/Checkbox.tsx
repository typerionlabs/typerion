import type {ReactNode} from 'react';
import {Checkbox as AriaCheckbox} from 'react-aria-components';

import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {checkbox} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type CheckboxProps = {
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
  isDisabled?: boolean;
  children: ReactNode;
};

/*
 * Components.
 */

export function Checkbox({isSelected, onChange, isDisabled = false, children}: CheckboxProps) {
  const classes = checkbox();
  return (
    <AriaCheckbox
      className={classes.root}
      isSelected={isSelected}
      isDisabled={isDisabled}
      onChange={onChange}
    >
      <span className={classes.box}>
        <Icon glyph={checkGlyph} className={classes.mark} />
      </span>
      {children}
    </AriaCheckbox>
  );
}
