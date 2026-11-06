import {Button} from '#/Button.tsx';
import {useIsHydrated} from '#/useIsHydrated.ts';

/*
 * Components.
 */

/**
 * Back to where the author set a control, which on a slider as fine as the golden angle no drag can
 * find. Faded rather than gone when the control is already there, so the control beside it never
 * changes width. A press needs the page's code, so it waits for hydration.
 */
export function ResetButton({
  name,
  isAtDefault,
  className,
  onReset
}: {
  name: string;
  isAtDefault: boolean;
  className: string;
  onReset: () => void;
}) {
  const isHydrated = useIsHydrated();
  return (
    <Button
      className={className}
      size="sm"
      aria-label={`Reset ${name}`}
      isDisabled={isAtDefault || !isHydrated}
      onPress={onReset}
    >
      {/* Its word alone, until the reset glyph's licence allows it in this repository. */}
      Reset
    </Button>
  );
}
