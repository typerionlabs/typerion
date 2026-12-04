import {useContext} from 'react';
import type {ReactElement} from 'react';

import {ButtonPendingContext} from '#/buttonPending.ts';
import {loaderGlyph} from '#/glyphs.tsx';
import {cx} from '#styled-system/css/index.js';
import {icon, spinner} from '#styled-system/recipes/index.js';
import type {IconVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/**
 * An icon's drawing: the inner markup of a 24 by 24 drawing in `currentColor`. Each glyph is its own
 * export, so only the icons an app draws ship.
 */
export type Glyph = ReactElement;

export type IconProps = Pick<IconVariant, 'size' | 'alignment'> & {
  glyph: Glyph;
  label?: string;
  className?: string;
};

/*
 * Constants.
 */

const EMPTY_LABEL =
  "Icon's `label` is empty. Omit `label` for a decorative icon, or give it the words that name it.";

const PENDING_STYLES = spinner();

/*
 * Components.
 */

/**
 * An icon, drawn in the color of the text around it. Given a `label`, it stands alone as an image with
 * that name. Without one, it's decoration beside the name its control already has.
 * @throws When `label` is empty or only spaces, which would leave an image with no name.
 */
export function Icon({glyph, size, alignment, label, className}: IconProps) {
  const isPending = useContext(ButtonPendingContext);
  // An empty name makes an image a screen reader can't name, which is worse than none.
  if (label !== undefined && label.trim() === '') {
    throw new Error(EMPTY_LABEL);
  }
  const role = label === undefined ? undefined : 'img';
  return (
    <svg
      className={cx(icon({size, alignment}), className)}
      viewBox="0 0 24 24"
      role={role}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      focusable="false"
    >
      {isPending ? (
        <>
          <g className={PENDING_STYLES.buttonGlyph}>{glyph}</g>
          <g
            className={cx(PENDING_STYLES.spinner, PENDING_STYLES.button)}
            data-button-progress
            aria-hidden="true"
          >
            {loaderGlyph}
          </g>
        </>
      ) : (
        glyph
      )}
    </svg>
  );
}
