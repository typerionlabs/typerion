import type {ReactElement} from 'react';

import {cx} from '#styled-system/css/index.js';
import {icon} from '#styled-system/recipes/index.js';
import type {IconVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/**
 * An icon's drawing: the inner markup of a 24 by 24 drawing in `currentColor`. Each glyph is its own
 * export, so only the icons an app draws ship.
 */
export type Glyph = ReactElement;

export type IconProps = Pick<IconVariant, 'size'> & {glyph: Glyph; label?: string; className?: string};

/*
 * Constants.
 */

const EMPTY_LABEL =
  "Icon's `label` is empty. Omit `label` for a decorative icon, or give it the words that name it.";

/*
 * Components.
 */

/**
 * An icon, drawn in the color of the text around it. Given a `label`, it stands alone as an image with
 * that name. Without one, it's decoration beside the name its control already has.
 * @throws When `label` is empty or only spaces, which would leave an image with no name.
 */
export function Icon({glyph, size, label, className}: IconProps) {
  // An empty name makes an image a screen reader can't name, which is worse than none.
  if (label !== undefined && label.trim() === '') {
    throw new Error(EMPTY_LABEL);
  }
  const role = label === undefined ? undefined : 'img';
  return (
    <svg
      className={cx(icon({size}), className)}
      viewBox="0 0 24 24"
      role={role}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      focusable="false"
    >
      {glyph}
    </svg>
  );
}
