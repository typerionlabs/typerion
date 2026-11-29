import {assertBounds, assertDay, assertRangeOrder} from '#/dateChecks.ts';
import {PickerField} from '#/PickerField.tsx';
import type {ControlInteraction} from '#/types/controls.ts';

/*
 * Types.
 */

/** An ISO day between optional bounds. Reset returns to the author's `defaultValue`. */
export type DatePickerProps = {
  label: string;
  value: string;
  defaultValue: string;
  min?: string;
  max?: string;
} & ControlInteraction<(value: string) => void>;

/** Two ISO days, start then end, between optional `min` and `max` days. */
export type DateRangePickerProps = {
  label: string;
  value: readonly [string, string];
  defaultValue: readonly [string, string];
  min?: string;
  max?: string;
} & ControlInteraction<(value: readonly [string, string]) => void>;

/*
 * Components.
 */

/** A day typed by its parts or picked from a calendar, with Reset beside the shared lazy field. */
export function DatePicker(props: DatePickerProps) {
  assertDay(props.label, props.value);
  assertDay(props.label, props.defaultValue);
  assertBounds(props.label, props.min, props.max);
  const availability = props.isDisabled === true ? 'disabled' : 'enabled';
  return (
    <PickerField
      label={props.label}
      field={{kind: 'date', value: props.value, min: props.min, max: props.max, onChange: props.onChange}}
      isAtDefault={props.value === props.defaultValue}
      zone={undefined}
      availability={availability}
      onReset={() => {
        if (availability === 'enabled') {
          props.onChange?.(props.defaultValue);
        }
      }}
    />
  );
}

/**
 * A range of days under its name, start then end, typed or picked from one calendar, with a reset. Where
 * its line is too narrow for it, as on a phone, its end stacks under its start.
 */
export function DateRangePicker({
  label,
  value,
  defaultValue,
  onChange,
  min,
  max,
  isDisabled = false
}: DateRangePickerProps) {
  for (const day of [...value, ...defaultValue]) {
    assertDay(label, day);
  }
  assertRangeOrder(label, value);
  assertRangeOrder(label, defaultValue);
  assertBounds(label, min, max);
  return (
    <PickerField
      label={label}
      field={{kind: 'dateRange', value, min, max, onChange}}
      isAtDefault={value[0] === defaultValue[0] && value[1] === defaultValue[1]}
      zone={undefined}
      availability={isDisabled ? 'disabled' : 'enabled'}
      onReset={() => {
        if (!isDisabled) {
          onChange?.(defaultValue);
        }
      }}
    />
  );
}
