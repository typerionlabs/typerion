import type {ComponentProps} from 'react';

import {Button} from '#/Button.tsx';
import {chevronDownGlyph, chevronRightGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {css} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type DisclosureRowProps = Pick<ComponentProps<typeof Button>, 'onPress' | 'isDisabled' | 'ref'> & {
  label: string;
  glyph?: Glyph;
  isExpanded: boolean;
  controls: string | undefined;
};

/*
 * Components.
 */

/** A column-aligned disclosure whose label fills the space before its state chevron. */
export function DisclosureRow({label, glyph, isExpanded, controls, ...props}: DisclosureRowProps) {
  return (
    <Button
      {...props}
      className={button({variant: 'disclosureRow'})}
      aria-expanded={isExpanded}
      aria-controls={controls}
    >
      {glyph !== undefined && <Icon glyph={glyph} />}
      <span className={css({flex: '1', textAlign: 'start'})}>{label}</span>
      <Icon glyph={isExpanded ? chevronDownGlyph : chevronRightGlyph} />
    </Button>
  );
}
