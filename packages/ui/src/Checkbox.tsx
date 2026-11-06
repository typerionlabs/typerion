import type {ReactNode} from 'react';
import {Checkbox as AriaCheckbox} from 'react-aria-components';

import {checkGlyph, mixedGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {checkbox} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type CheckboxProps = {
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
  isDisabled?: boolean;
  /** Some of what it stands for is picked, as a header's box over some of a table's rows. */
  isIndeterminate?: boolean;
  /** The label names the box for a screen reader without showing, where what it picks is beside it. */
  isLabelHidden?: boolean;
  children: ReactNode;
};

/*
 * Components.
 */

export function Checkbox({
  isSelected,
  onChange,
  isDisabled = false,
  isIndeterminate = false,
  isLabelHidden = false,
  children
}: CheckboxProps) {
  const classes = checkbox({labelVisibility: isLabelHidden ? 'hidden' : 'shown'});
  return (
    <AriaCheckbox
      className={classes.root}
      isSelected={isSelected}
      isIndeterminate={isIndeterminate}
      isDisabled={isDisabled}
      onChange={onChange}
    >
      <span className={classes.box}>
        <Icon glyph={isIndeterminate ? mixedGlyph : checkGlyph} className={classes.mark} />
      </span>
      <span className={classes.label}>{children}</span>
    </AriaCheckbox>
  );
}
