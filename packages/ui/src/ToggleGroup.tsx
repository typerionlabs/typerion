import {ToggleButton, ToggleButtonGroup} from 'react-aria-components';

import type {SegmentOption} from '#/SegmentedControl.tsx';
import {button, choicePills} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ToggleGroupProps<Id extends string> = {
  label: string;
  selected: Id | undefined;
  options: readonly SegmentOption<Id>[];
  onChange: (id: Id) => void;
};

/*
 * Components.
 */

/** A wrapping single choice that can start empty. Arrows move focus, Space or Enter selects. */
export function ToggleGroup<Id extends string>({label, selected, options, onChange}: ToggleGroupProps<Id>) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      className={choicePills().pills}
      orientation="horizontal"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={selected === undefined ? [] : [selected]}
      onSelectionChange={keys => {
        const chosen = options.find(option => keys.has(option.id));
        if (chosen !== undefined) {
          onChange(chosen.id);
        }
      }}
    >
      {options.map(option => (
        <ToggleButton key={option.id} id={option.id} className={button()}>
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
