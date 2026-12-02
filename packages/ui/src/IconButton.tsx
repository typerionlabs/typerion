import type {HotkeyChord} from '@tanstack/react-hotkeys';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import type {ButtonLook} from '#/Button.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {IconButtonFace} from '#/IconButtonFace.tsx';
import {useKeyboardPlatform} from '#/KeyboardPlatformProvider.tsx';
import {computeAriaShortcuts} from '#/shortcuts.ts';
import {ButtonProgress} from '#/Spinner.tsx';
import {Tooltip} from '#/Tooltip.tsx';

/*
 * Types.
 */

export type IconButtonProps = Pick<ButtonLook, 'size' | 'variant'> & {
  glyph: Glyph;
  label: string;
  shortcut?: HotkeyChord;
  tooltip?: 'name' | 'none';
  'aria-describedby'?: string;
} & Omit<AriaButtonProps, 'className' | 'children' | 'aria-label' | 'aria-describedby' | 'render'>;

/*
 * Components.
 */

/**
 * A button that is only an icon, for a glyph everyone reads. Its `label` names it and its tooltip, and
 * its `shortcut` is announced as its key. Repeated controls can omit the name tooltip.
 */
export function IconButton({
  glyph,
  label,
  shortcut,
  tooltip = 'name',
  variant,
  size = 'md',
  ...props
}: IconButtonProps) {
  const platform = useKeyboardPlatform();
  const control = (
    <IconButtonFace
      {...props}
      aria-label={label}
      variant={variant}
      size={size}
      ariaKeyshortcuts={computeAriaShortcuts(shortcut, platform)}
    >
      {({isPending}) => (
        <>
          <Icon glyph={glyph} />
          {isPending && <ButtonProgress />}
        </>
      )}
    </IconButtonFace>
  );
  if (tooltip === 'none') {
    return control;
  }
  return (
    <Tooltip label={label} shortcut={shortcut}>
      {control}
    </Tooltip>
  );
}
