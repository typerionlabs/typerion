import {Button as AriaButton} from 'react-aria-components';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import type {ButtonLook} from '#/Button.tsx';
import {EarlyButton} from '#/EarlyButton.tsx';
import {chevronDownGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {Tooltip} from '#/Tooltip.tsx';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type DisclosureButtonProps = Pick<ButtonLook, 'size'> &
  Omit<
    AriaButtonProps,
    'className' | 'children' | 'aria-label' | 'aria-expanded' | 'aria-controls' | 'render'
  > & {
    /** Its name and its tooltip, such as "Options for column day". */
    label: string;
    glyph?: Glyph;
    isExpanded: boolean;
    /** The id of the content it shows, which it names only while that content is shown. */
    controls: string;
    /** Whether the content it shows holds a setting, such as a filter, even while hidden. */
    isSet?: boolean;
  };

/*
 * Components.
 */

/**
 * A button that shows or hides content in place, elsewhere on the page, as a glyph. Its glyph takes the
 * accent while that content is shown, or holds a setting.
 */
export function DisclosureButton({
  label,
  glyph = chevronDownGlyph,
  isExpanded,
  controls,
  isSet = false,
  size = 'sm',
  ...props
}: DisclosureButtonProps) {
  const setMark = isSet ? '' : undefined;
  const controlled = isExpanded ? controls : undefined;
  return (
    <Tooltip label={label}>
      <AriaButton
        {...props}
        aria-label={label}
        className={button({variant: 'disclosure', size, shape: 'icon'})}
        // React Aria passes only the attributes it knows, which leaves out a data mark of ui's own.
        render={buttonProps => (
          <EarlyButton
            {...buttonProps}
            aria-expanded={isExpanded}
            aria-controls={controlled}
            data-set={setMark}
          />
        )}
      >
        <Icon glyph={glyph} />
      </AriaButton>
    </Tooltip>
  );
}
