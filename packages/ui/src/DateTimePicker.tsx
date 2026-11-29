import {assertWallClock, assertZonedClock} from '#/dateChecks.ts';
import {formatZoneName} from '#/dateParts.ts';
import {PickerField} from '#/PickerField.tsx';
import type {ControlInteraction} from '#/types/controls.ts';

/*
 * Types.
 */

/** An ISO date and time to the minute, optionally in an IANA zone. Reset returns to `defaultValue`. */
export type DateTimePickerProps = {
  label: string;
  value: string;
  defaultValue: string;
  timeZone?: string;
} & ControlInteraction<(value: string) => void>;

/*
 * Components.
 */

/** Contains the shared lazy picker field, with its zone and Reset wrapping below on narrow lines. */
export function DateTimePicker(props: DateTimePickerProps) {
  for (const wallClock of [props.value, props.defaultValue]) {
    assertWallClock(props.label, wallClock);
    if (props.timeZone !== undefined) {
      assertZonedClock(props.label, wallClock, props.timeZone);
    }
  }
  const zone = props.timeZone === undefined ? undefined : formatZoneName(props.timeZone);
  const availability = props.isDisabled === true ? 'disabled' : 'enabled';
  return (
    <PickerField
      label={props.label}
      field={{kind: 'datetime', value: props.value, timeZone: props.timeZone, onChange: props.onChange}}
      isAtDefault={props.value === props.defaultValue}
      zone={zone}
      availability={availability}
      onReset={() => {
        if (availability === 'enabled') {
          props.onChange?.(props.defaultValue);
        }
      }}
    />
  );
}
