import {Button} from '#/Button.tsx';
import {resetGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {ControlInteraction} from '#/types/controls.ts';
import {resetWord} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/**
 * Back to where the author set a control, which on a slider as fine as the golden angle no drag can
 * find. Faded rather than gone when the control is already there, so the control beside it never
 * changes width.
 */
export function ResetButton({
  name,
  isAtDefault,
  className,
  onReset,
  isDisabled = false
}: {
  name: string;
  isAtDefault: boolean;
  className: string;
} & ControlInteraction<() => void, 'onReset'>) {
  return (
    <Button
      className={className}
      size="sm"
      aria-label={`Reset ${name}`}
      isDisabled={isDisabled || isAtDefault}
      onPress={onReset}
    >
      <Icon glyph={resetGlyph} size="label" />
      <span className={resetWord()}>Reset</span>
    </Button>
  );
}
