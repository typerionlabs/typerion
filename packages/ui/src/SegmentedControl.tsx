import type {Glyph} from '#/Icon.tsx';
import {SegmentedTrack} from '#/SegmentedTrack.tsx';

/*
 * Types.
 */

export type SegmentOption<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly icon?: Glyph;
};

export type SegmentedControlProps<Id extends string> = {
  label: string;
  selected: Id;
  options: readonly SegmentOption<Id>[];
  onChange: (id: Id) => void;
  isDisabled?: boolean;
};

/*
 * Components.
 */

/** A labeled choice on a sliding pill. Arrows move focus. Space or Enter selects. */
export function SegmentedControl<Id extends string>(props: SegmentedControlProps<Id>) {
  return <SegmentedTrack {...props} face="labels" />;
}
