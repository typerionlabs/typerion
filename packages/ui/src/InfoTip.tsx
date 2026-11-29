import {useId} from 'react';

import type {ButtonLook} from '#/Button.tsx';
import {infoFilledGlyph, infoGlyph} from '#/deferredGlyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {IconButtonFace} from '#/IconButtonFace.tsx';
import {TipAnchor} from '#/Toggletip.tsx';

/*
 * Types.
 */

export type InfoTipProps = Pick<ButtonLook, 'size'> & {label: string; tip: string};

/*
 * Constants.
 */

const GLYPH_SIZES = {sm: 'xs', md: 'md'} as const;

/*
 * Components.
 */

/** An inline information control described by its tip, opened by hover, focus or a press. */
export function InfoTip({label, tip, size = 'md'}: InfoTipProps) {
  const tipId = useId();
  return (
    <TipAnchor tip={tip} tipId={tipId}>
      <IconButtonFace
        aria-label={label}
        aria-describedby={tipId}
        variant="infoTip"
        size={size}
        ariaKeyshortcuts={undefined}
      >
        <Icon glyph={infoGlyph} size={GLYPH_SIZES[size]} />
        <Icon glyph={infoFilledGlyph} size={GLYPH_SIZES[size]} />
      </IconButtonFace>
    </TipAnchor>
  );
}
