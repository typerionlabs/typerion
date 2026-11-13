import {lazy, Suspense, useId} from 'react';
import {useLocale} from 'react-aria-components';

import {assertBounds, assertDay, assertRangeOrder, assertWallClock, assertZonedClock} from '#/dateChecks.ts';
import {computeDateParts, computeDateTimeParts, formatZoneName} from '#/dateParts.ts';
import type {DatePart} from '#/dateParts.ts';
import type {DateField} from '#/DatePickerField.tsx';
import {calendarGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {useLazyPicker} from '#/lazyPicker.ts';
import {ResetButton} from '#/ResetButton.tsx';
import type {ControlAvailability, ControlInteraction} from '#/types/controls.ts';
import {datePicker} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/**
 * One day as an ISO day, `2026-10-26`, between optional `min` and `max` days, or with `granularity`
 * `minute` a time on the clock, `2026-10-29T09:00`. A `timeZone`, an IANA zone, is named beside it, and
 * its calendar marks today as that zone has it. `defaultValue` is where the author set it, which Reset
 * goes back to.
 */
export type DatePickerProps = {
  label: string;
  value: string;
  defaultValue: string;
} & ControlInteraction<(value: string) => void> &
  (
    | {granularity?: 'day'; min?: string; max?: string; timeZone?: never}
    | {granularity: 'minute'; timeZone?: string; min?: never; max?: never}
  );

/** Two ISO days, start then end, between optional `min` and `max` days. */
export type DateRangePickerProps = {
  label: string;
  value: readonly [string, string];
  defaultValue: readonly [string, string];
  min?: string;
  max?: string;
} & ControlInteraction<(value: readonly [string, string]) => void>;

type FieldProps = {
  label: string;
  field: DateField;
  isAtDefault: boolean;
  zone: string | undefined;
  availability: ControlAvailability;
  onReset: () => void;
};

/*
 * Constants.
 */

/** Loaded apart from the page, so only a page with a date pays for the picker and its calendar. */
const DatePickerField = lazy(() => loadDatePickerField().then(module => ({default: module.DatePickerField})));

/*
 * Components.
 */

/**
 * A day, or a date and time, under its name, typed by its parts or picked from a calendar, with a reset.
 * The field yields room for its named zone and reset when its line is narrow.
 * The field shows the value from the server's markup on, and a press on its calendar button before the
 * page's code loads opens the calendar once it has.
 */
export function DatePicker(props: DatePickerProps) {
  assertDatePicker(props);
  const field: DateField =
    props.granularity === 'minute'
      ? {kind: 'datetime', value: props.value, timeZone: props.timeZone, onChange: props.onChange}
      : {kind: 'date', value: props.value, min: props.min, max: props.max, onChange: props.onChange};
  const zone = props.timeZone === undefined ? undefined : formatZoneName(props.timeZone);
  const availability = props.isDisabled === true ? 'disabled' : 'enabled';
  return (
    <PickerField
      label={props.label}
      field={field}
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

/** The name, the field resting until its picker wakes in the same box, the zone and the reset. */
function PickerField({label, field, isAtDefault, zone, availability, onReset}: FieldProps) {
  const fieldId = useId();
  const labelId = `${fieldId}-label`;
  const isDisabled = availability === 'disabled';
  const {hostRef, isWanted, restingButton, pickerStart} = useLazyPicker(`${fieldId}-picker`, {
    name: 'Calendar',
    labelId,
    preload: loadDatePickerField,
    availability
  });
  // React Aria's locale: the server's during the server render and hydration, so the page hydrates the
  // text it was sent, then the reader's, as the picker writes it.
  const {locale} = useLocale();
  const classes = datePicker({kind: field.kind});
  const resting = (
    <div
      className={classes.group}
      role="group"
      aria-labelledby={labelId}
      aria-disabled={isDisabled || undefined}
      data-disabled={isDisabled || undefined}
    >
      {field.kind === 'dateRange' ? (
        <>
          <RestingParts parts={computeDateParts(field.value[0], locale)} kind={field.kind} locale={locale} />
          <span className={classes.dash} aria-hidden="true">
            –
          </span>
          <RestingParts parts={computeDateParts(field.value[1], locale)} kind={field.kind} locale={locale} />
        </>
      ) : (
        <RestingParts parts={computeFieldParts(field, locale)} kind={field.kind} locale={locale} />
      )}
      <button className={classes.calendarButton} {...restingButton}>
        <Icon glyph={calendarGlyph} size="text" />
      </button>
    </div>
  );
  return (
    <div className={classes.root}>
      <span className={classes.label} id={labelId}>
        {label}
      </span>
      <div className={classes.line}>
        <div ref={hostRef} className={classes.field}>
          <Suspense fallback={resting}>
            {isWanted ? (
              <DatePickerField
                label={label}
                labelId={labelId}
                field={field}
                availability={availability}
                {...pickerStart}
              />
            ) : (
              resting
            )}
          </Suspense>
        </div>
        {zone !== undefined && <span className={classes.zone}>{zone}</span>}
        <ResetButton
          name={label}
          isAtDefault={isAtDefault}
          isDisabled={isDisabled}
          className={classes.reset}
          onReset={onReset}
        />
      </div>
    </div>
  );
}

/** A written date's parts, laid out as the picker's field lays out its segments, resting until it wakes. */
function RestingParts({
  parts,
  kind,
  locale
}: {
  parts: readonly DatePart[];
  kind: DateField['kind'];
  locale: string;
}) {
  const classes = datePicker({kind});
  return (
    // Written in React Aria's locale, which is the server's until the page hydrates, so it's marked
    // with it for the page to hide while the reader's differs.
    <span className={classes.input} data-locale={locale}>
      {parts.map((part, index) => (
        <span key={index} className={classes.segment} data-type={part.type}>
          {part.text}
        </span>
      ))}
    </span>
  );
}

/*
 * Helpers.
 */

/** Throws with its reason unless every value, bound and zone the author gave can be shown. */
function assertDatePicker(props: DatePickerProps): void {
  const values = [props.value, props.defaultValue];
  if (props.granularity !== 'minute') {
    for (const day of values) {
      assertDay(props.label, day);
    }
    assertBounds(props.label, props.min, props.max);
    return;
  }
  for (const wallClock of values) {
    assertWallClock(props.label, wallClock);
    if (props.timeZone !== undefined) {
      assertZonedClock(props.label, wallClock, props.timeZone);
    }
  }
}

function computeFieldParts(field: Exclude<DateField, {kind: 'dateRange'}>, locale: string) {
  return field.kind === 'datetime'
    ? computeDateTimeParts(field.value, locale)
    : computeDateParts(field.value, locale);
}

function loadDatePickerField() {
  return import('#/DatePickerField.tsx');
}
