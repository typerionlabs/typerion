import type {HotkeyChord} from '@tanstack/react-hotkeys';

import type {Glyph} from '#/Icon.tsx';
import {SegmentedTrack} from '#/SegmentedTrack.tsx';

/*
 * Types.
 */

export type IconSegmentedControlProps<Id extends string> = {
  label: string;
  selected: Id;
  options: readonly {readonly id: Id; readonly label: string; readonly icon: Glyph}[];
  onChange: (id: Id) => void;
  isDisabled?: boolean;
  shortcut?: HotkeyChord;
};

/*
 * Components.
 */

/** Icon-only choices with accessible names and name/shortcut tooltips, on a shared sliding track. */
export function IconSegmentedControl<Id extends string>(props: IconSegmentedControlProps<Id>) {
  return <SegmentedTrack {...props} face="icons" />;
}
