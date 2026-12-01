import {Button} from '#/Button.tsx';
import {resetGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {ControlInteraction} from '#/types/controls.ts';

/*
 * Components.
 */

/**
 * Back to where the author set a control, which on a slider as fine as the golden angle no drag can
 * find. It ends its control's label row. Faded rather than gone when the control is already there, so
 * the value beside it never moves.
 */
export function ResetButton({
  name,
  isAtDefault,
  onReset,
  isDisabled = false
}: {
  name: string;
  isAtDefault: boolean;
} & ControlInteraction<() => void, 'onReset'>) {
  return (
    <Button size="sm" aria-label={`Reset ${name}`} isDisabled={isDisabled || isAtDefault} onPress={onReset}>
      <Icon glyph={resetGlyph} size="label" />
      Reset
    </Button>
  );
}
