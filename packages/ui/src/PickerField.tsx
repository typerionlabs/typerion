import {useId} from 'react';
import {useLocale} from 'react-aria-components';

import {computeDateParts, computeDateTimeParts} from '#/dateParts.ts';
import type {DatePart} from '#/dateParts.ts';
import type {DateField} from '#/DatePickerField.tsx';
import {calendarGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {createLazyPart} from '#/lazyPart.ts';
import {useLazyPicker} from '#/lazyPicker.ts';
import {ResetButton} from '#/ResetButton.tsx';
import type {ControlAvailability} from '#/types/controls.ts';
import {datePicker} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

/** Loaded apart from the page, so only a page with a date pays for the picker and its calendar. */
const DATE_PICKER_FIELD = createLazyPart(() =>
  import('#/DatePickerField.tsx').then(module => module.DatePickerField)
);

/*
 * Components.
 */

/** The name, the field resting until its picker wakes in the same box, the zone and the reset. */
export function PickerField({
  label,
  field,
  isAtDefault,
  zone,
  availability,
  onReset
}: {
  label: string;
  field: DateField;
  isAtDefault: boolean;
  zone: string | undefined;
  availability: ControlAvailability;
  onReset: () => void;
}) {
  const fieldId = useId();
  const labelId = `${fieldId}-label`;
  const isDisabled = availability === 'disabled';
  const {
    hostRef,
    Picker: DatePickerField,
    restingButton,
    pickerStart
  } = useLazyPicker(`${fieldId}-picker`, {
    name: 'Calendar',
    labelId,
    part: DATE_PICKER_FIELD,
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
          {DatePickerField === undefined ? (
            resting
          ) : (
            <DatePickerField
              label={label}
              labelId={labelId}
              field={field}
              availability={availability}
              {...pickerStart}
            />
          )}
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

function computeFieldParts(field: Exclude<DateField, {kind: 'dateRange'}>, locale: string) {
  return field.kind === 'datetime'
    ? computeDateTimeParts(field.value, locale)
    : computeDateParts(field.value, locale);
}
