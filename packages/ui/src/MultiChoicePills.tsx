import {useEffect, useEffectEvent, useId} from 'react';

import type {PillOption} from '#/ChoicePills.tsx';
import {takeEarlyInput} from '#/earlyInput.ts';
import {computePillId, Pills} from '#/Pills.tsx';
import type {ControlInteraction} from '#/types/controls.ts';

/*
 * Types.
 */

export type MultiChoicePillsProps = {
  label: string;
  options: readonly PillOption[];
  value: readonly string[];
} & ControlInteraction<(value: readonly string[]) => void>;

/*
 * Components.
 */

/** Independent checkbox pills. Pre-hydration picks are adopted with `EARLY_INPUT_SCRIPT`. */
export function MultiChoicePills({label, options, value, onChange, isDisabled}: MultiChoicePillsProps) {
  const groupId = useId();
  const availability = isDisabled === true ? 'disabled' : 'enabled';
  const flip = (changes: ReadonlyMap<string, boolean>): void => {
    if (availability === 'disabled') {
      return;
    }
    const picked = options
      .map(option => option.value)
      .filter(option => changes.get(option) ?? value.includes(option));
    onChange?.(picked);
  };
  // Consume disabled records too, so enabling never replays an earlier pick.
  const adoptEarlyInput = useEffectEvent(() => {
    const changes = new Map(
      options.flatMap((option, index) => {
        const early = takeEarlyInput(computePillId(groupId, index));
        return early === undefined ? [] : [[option.value, early === 'true'] as const];
      })
    );
    if (changes.size > 0) {
      flip(changes);
    }
  });
  useEffect(() => {
    adoptEarlyInput();
  }, []);
  return (
    <Pills
      label={label}
      groupId={groupId}
      options={options}
      value={value}
      availability={availability}
      inputType="checkbox"
      readIsPicked={option => value.includes(option.value)}
      onFlip={(option, isPicked) => flip(new Map([[option.value, isPicked]]))}
    />
  );
}
