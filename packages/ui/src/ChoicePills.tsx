import {useId} from 'react';

import {useEarlyInput} from '#/earlyInput.ts';
import type {Glyph} from '#/Icon.tsx';
import {Pills} from '#/Pills.tsx';
import type {ControlInteraction} from '#/types/controls.ts';

/*
 * Types.
 */

export type PillOption = {
  readonly value: string;
  readonly label: string;
  readonly icon?: Glyph;
  /** A series' color beside the words, as a chart draws the series, in any CSS color. */
  readonly swatch?: string;
};

export type ChoicePillsProps = {
  label: string;
  options: readonly PillOption[];
  value: string;
} & ControlInteraction<(value: string) => void>;

/*
 * Components.
 */

/** Radio pills with arrow-key selection. Pre-hydration picks are adopted with `EARLY_INPUT_SCRIPT`. */
export function ChoicePills({label, options, value, onChange, isDisabled}: ChoicePillsProps) {
  const groupId = useId();
  const availability = isDisabled === true ? 'disabled' : 'enabled';
  const pick = (picked: string): void => {
    if (availability === 'enabled' && picked !== value) {
      onChange?.(picked);
    }
  };
  useEarlyInput(
    groupId,
    early => {
      if (options.some(option => option.value === early)) {
        pick(early);
      }
    },
    availability
  );
  return (
    <Pills
      label={label}
      groupId={groupId}
      options={options}
      value={value}
      availability={availability}
      inputType="radio"
      readIsPicked={option => option.value === value}
      onFlip={option => pick(option.value)}
    />
  );
}
