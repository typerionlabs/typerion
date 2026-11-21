import {parseDate, parseDateTime, toCalendarDateTime, toZoned} from '@internationalized/date';
import type {CalendarDate, CalendarDateTime, ZonedDateTime} from '@internationalized/date';
import {useLayoutEffect, useRef, useState} from 'react';
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  DateInput,
  DatePicker,
  DateRangePicker,
  DateSegment,
  Group,
  Heading,
  RangeCalendar
} from 'react-aria-components';
import type {DateValue} from 'react-aria-components';

import {calendarGlyph, nextGlyph, previousGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {useRequestedOpen} from '#/lazyPicker.ts';
import {Popover} from '#/Popover.tsx';
import type {ControlAvailability} from '#/types/controls.ts';
import {useAvailabilityFence} from '#/useAvailabilityFence.ts';
import {datePicker} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/** What a date picker holds, as its page sends and receives it. A disabled one may have no `onChange`. */
export type DateField =
  | {
      readonly kind: 'date';
      readonly value: string;
      readonly min: string | undefined;
      readonly max: string | undefined;
      readonly onChange: ((value: string) => void) | undefined;
    }
  | {
      readonly kind: 'dateRange';
      readonly value: readonly [string, string];
      readonly min: string | undefined;
      readonly max: string | undefined;
      readonly onChange: ((value: readonly [string, string]) => void) | undefined;
    }
  /** A time on the clock, to the minute, `2026-10-29T09:00`, in `timeZone` or the reader's own. */
  | {
      readonly kind: 'datetime';
      readonly value: string;
      readonly timeZone: string | undefined;
      readonly onChange: ((value: string) => void) | undefined;
    };

type PickerProps<Field extends DateField> = Omit<Parameters<typeof DatePickerField>[0], 'field'> & {
  readonly field: Field;
};

type Range = {readonly start: CalendarDate; readonly end: CalendarDate} | null;

/** What a single picker holds: a day, a time on the reader's clock, or a time in a fixed zone. */
type Picked = CalendarDate | CalendarDateTime | ZonedDateTime | null;

/*
 * Constants.
 */

/**
 * Every month shows six weeks, the most any month spans, with the days of the months beside it in the
 * first and last weeks. The calendar keeps its height, so Previous and Next stay under a thumb stepping
 * through months.
 */
const WEEKS_SHOWN = 6;

const FIRST_FOUR_DIGIT_YEAR = 1000;

/** How long typing pauses before a typed date is sent, as a text box waits. */
const TYPING_SETTLE_MS = 300;

/** A time on the clock as the page holds it: to the minute, `2026-10-29T09:00`. */
const WALL_CLOCK_LENGTH = 16;

/*
 * Components.
 */

/**
 * A day, a range of days, or a date and time, typed by its parts or picked from a calendar. Built on
 * React Aria, so the keyboard, a screen reader and touch each work as the platform's own pickers do. It
 * takes the resting field's place, in the same box.
 */
export function DatePickerField({
  field,
  ...props
}: {
  readonly label: string;
  readonly labelId: string;
  readonly field: DateField;
  readonly availability: ControlAvailability;
  readonly isOpenAtStart: boolean;
  readonly isFocusedAtStart: boolean;
  readonly onClose: () => void;
}) {
  if (field.kind === 'dateRange') {
    return <RangePicker {...props} field={field} />;
  }
  return <SinglePicker {...props} field={field} />;
}

/** One day, or one date and time, to the minute. */
function SinglePicker({
  label,
  labelId,
  field,
  availability,
  isOpenAtStart,
  isFocusedAtStart,
  onClose
}: PickerProps<Exclude<DateField, {kind: 'dateRange'}>>) {
  const granularity = field.kind === 'datetime' ? 'minute' : 'day';
  const bounds = field.kind === 'date' ? field : {min: undefined, max: undefined};
  const minValue = parseBound(bounds.min);
  const maxValue = parseBound(bounds.max);
  const open = useRequestedOpen(isOpenAtStart, onClose, availability);
  const {draft, setDraft, sendWhole, flush} = useTypedDraft<Picked, string>({
    isOpen: open.isOpen,
    availability,
    computeSent: date =>
      date === null || date.year < FIRST_FOUR_DIGIT_YEAR || !checkIsWithin(date, minValue, maxValue)
        ? undefined
        : writeDate(date, granularity),
    onChange: field.onChange
  });
  const value = readPickerValue(field);
  const classes = datePicker({kind: field.kind});
  return (
    <DatePicker
      aria-labelledby={labelId}
      // Marked invalid as it's typed, since a field outside a form never submits to be checked.
      validationBehavior="aria"
      granularity={granularity}
      isDisabled={availability === 'disabled'}
      value={draft === undefined ? value : draft}
      minValue={minValue}
      maxValue={maxValue}
      // The zone is named beside the field, so the field shows the clock alone.
      hideTimeZone
      isOpen={open.isOpen}
      onOpenChange={open.onOpenChange}
      onFocusChange={isFocused => {
        if (!isFocused) {
          flush();
        }
      }}
      onChange={(date: DateValue | null) => {
        const picked = date as Picked;
        setDraft(picked);
        sendWhole(picked);
      }}
    >
      <Group className={classes.group}>
        <SegmentsInput kind={field.kind} slot={undefined} />
        <CalendarButton kind={field.kind} isFocusedAtStart={isFocusedAtStart} />
      </Group>
      <Popover label={label} placement="bottom start" fit="snug">
        <Calendar weeksInMonth={WEEKS_SHOWN}>
          <CalendarBody kind={field.kind} />
        </Calendar>
      </Popover>
    </DatePicker>
  );
}

/** Two days, start then end, picked from one calendar: a first press for the start, a second for the end. */
function RangePicker({
  label,
  labelId,
  field,
  availability,
  isOpenAtStart,
  isFocusedAtStart,
  onClose
}: PickerProps<Extract<DateField, {kind: 'dateRange'}>>) {
  const minValue = parseBound(field.min);
  const maxValue = parseBound(field.max);
  const open = useRequestedOpen(isOpenAtStart, onClose, availability);
  const {draft, setDraft, sendWhole, flush} = useTypedDraft<Range, readonly [string, string]>({
    isOpen: open.isOpen,
    availability,
    computeSent: range => computeSentRange(range, minValue, maxValue),
    onChange: field.onChange
  });
  const value = {start: parseDate(field.value[0]), end: parseDate(field.value[1])};
  const classes = datePicker({kind: 'dateRange'});
  return (
    <DateRangePicker
      aria-labelledby={labelId}
      // Marked invalid as it's typed, since a field outside a form never submits to be checked.
      validationBehavior="aria"
      isDisabled={availability === 'disabled'}
      value={draft === undefined ? value : draft}
      minValue={minValue}
      maxValue={maxValue}
      isOpen={open.isOpen}
      onOpenChange={open.onOpenChange}
      onFocusChange={isFocused => {
        if (!isFocused) {
          flush();
        }
      }}
      onChange={range => {
        const next =
          range === null ? null : {start: range.start as CalendarDate, end: range.end as CalendarDate};
        setDraft(next);
        sendWhole(next);
      }}
    >
      <Group className={classes.group}>
        <SegmentsInput kind="dateRange" slot="start" />
        <span className={classes.dash} aria-hidden="true">
          –
        </span>
        <SegmentsInput kind="dateRange" slot="end" />
        <CalendarButton kind="dateRange" isFocusedAtStart={isFocusedAtStart} />
      </Group>
      <Popover label={label} placement="bottom start" fit="snug">
        <RangeCalendar weeksInMonth={WEEKS_SHOWN}>
          <CalendarBody kind="dateRange" />
        </RangeCalendar>
      </Popover>
    </DateRangePicker>
  );
}

/** A day's parts, each a segment the keyboard steps through, or a range's start or end. */
function SegmentsInput({kind, slot}: {kind: DateField['kind']; slot: 'start' | 'end' | undefined}) {
  const classes = datePicker({kind});
  return (
    <DateInput className={classes.input} slot={slot}>
      {segment => <DateSegment className={classes.segment} segment={segment} />}
    </DateInput>
  );
}

/** The field's calendar button, focused at once when the reader had focused the resting one. */
function CalendarButton({kind, isFocusedAtStart}: {kind: DateField['kind']; isFocusedAtStart: boolean}) {
  return (
    <Button className={datePicker({kind}).calendarButton} autoFocus={isFocusedAtStart}>
      <Icon glyph={calendarGlyph} size="text" />
    </Button>
  );
}

/** A calendar's month: its heading between the previous and next buttons, then its grid of days. */
function CalendarBody({kind}: {kind: DateField['kind']}) {
  const classes = datePicker({kind});
  return (
    <>
      <header className={classes.header}>
        <Button className={classes.navButton} slot="previous">
          <Icon glyph={previousGlyph} size="text" />
        </Button>
        <Heading className={classes.heading} />
        <Button className={classes.navButton} slot="next">
          <Icon glyph={nextGlyph} size="text" />
        </Button>
      </header>
      <CalendarGrid className={classes.grid}>
        <CalendarGridHeader>
          {day => <CalendarHeaderCell className={classes.weekday}>{day}</CalendarHeaderCell>}
        </CalendarGridHeader>
        <CalendarGridBody>{date => <CalendarCell className={classes.cell} date={date} />}</CalendarGridBody>
      </CalendarGrid>
    </>
  );
}

/*
 * Hooks.
 */

/**
 * A field's draft while the reader is in it, and when to send it. While they are, the field shows what
 * they typed, as a text box does, so a value that comes back mid-typing, carrying an older one, never
 * writes over the part being typed. A typed value goes once it is whole, its years all four digits,
 * and typing pauses: a year of 2 on the way to 2026 would be two thousand years off. A pick from the
 * open calendar goes at once, and so does a whole value when the reader leaves. Cleared parts leave
 * the value where it was. Disabling drops the draft and what waits to be sent, so enabling the field
 * again sends nothing typed before.
 * @sideEffect Sends on a timer, which it clears on unmount and on each change of availability.
 */
function useTypedDraft<Value, Sent>({
  isOpen,
  availability,
  computeSent,
  onChange
}: {
  isOpen: boolean;
  availability: ControlAvailability;
  computeSent: (value: Value) => Sent | undefined;
  onChange: ((value: Sent) => void) | undefined;
}) {
  const isDisabled = availability === 'disabled';
  const [draft, setDraft] = useState<Value | undefined>(undefined);
  if (isDisabled && draft !== undefined) {
    setDraft(undefined);
  }
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // A send timed under one availability never lands under another, even when its timer fires before
  // the change's passive effects run.
  const fenceRef = useAvailabilityFence(availability);
  useLayoutEffect(() => () => clearTimeout(settle.current), [availability]);
  const send = (value: Value): void => {
    clearTimeout(settle.current);
    const sent = computeSent(value);
    if (!isDisabled && sent !== undefined) {
      onChange?.(sent);
    }
  };
  return {
    draft,
    setDraft: (value: Value): void => {
      if (!isDisabled) {
        setDraft(value);
      }
    },
    /** @sideEffect Sends at once from an open calendar, or once typing pauses. */
    sendWhole: (value: Value): void => {
      clearTimeout(settle.current);
      if (isDisabled || computeSent(value) === undefined) {
        return;
      }
      if (isOpen) {
        send(value);
        return;
      }
      const {generation} = fenceRef.current;
      settle.current = setTimeout(() => {
        if (fenceRef.current.generation === generation) {
          send(value);
        }
      }, TYPING_SETTLE_MS);
    },
    /** @sideEffect Sends a whole draft at once, and lets the field show the page's value again. */
    flush: (): void => {
      if (draft !== undefined) {
        send(draft);
      }
      setDraft(undefined);
    }
  };
}

/*
 * Helpers.
 */

function parseBound(day: string | undefined): CalendarDate | undefined {
  return day === undefined ? undefined : parseDate(day);
}

/**
 * The picker's value. A time in a fixed zone is held in it, so the calendar marks today as that zone
 * has it. A time the zone's clocks skip as they spring forward, which only a reader can type, moves
 * forward by the skipped hour, as the clocks do.
 */
function readPickerValue(
  field: Exclude<DateField, {kind: 'dateRange'}>
): CalendarDate | CalendarDateTime | ZonedDateTime {
  if (field.kind === 'date') {
    return parseDate(field.value);
  }
  const wallClock = parseDateTime(field.value);
  return field.timeZone === undefined ? wallClock : toZoned(wallClock, field.timeZone);
}

/**
 * A typed or picked range as the page takes it: whole, within its bounds, and start then end, so a
 * reader who types the end first still sends the days in order.
 */
function computeSentRange(
  range: Range,
  minValue: CalendarDate | undefined,
  maxValue: CalendarDate | undefined
): readonly [string, string] | undefined {
  if (range === null) {
    return undefined;
  }
  const days = [range.start, range.end].toSorted((first, second) => first.compare(second));
  const isWhole = days.every(
    day => day.year >= FIRST_FOUR_DIGIT_YEAR && checkIsWithin(day, minValue, maxValue)
  );
  const [start, end] = days;
  if (!isWhole || start === undefined || end === undefined) {
    return undefined;
  }
  return [start.toString(), end.toString()];
}

/** Whether a day or time falls on a day between `minValue` and `maxValue`, each optional. */
function checkIsWithin(
  date: CalendarDate | CalendarDateTime | ZonedDateTime,
  minValue: CalendarDate | undefined,
  maxValue: CalendarDate | undefined
): boolean {
  return (
    (minValue === undefined || date.compare(minValue) >= 0) &&
    (maxValue === undefined || date.compare(maxValue) <= 0)
  );
}

/** A picked day as its ISO day, or a picked time as its clock reading to the minute. */
function writeDate(
  date: CalendarDate | CalendarDateTime | ZonedDateTime,
  granularity: 'day' | 'minute'
): string {
  if (granularity === 'day') {
    return date.toString();
  }
  const wallClock = 'timeZone' in date ? toCalendarDateTime(date) : date;
  return wallClock.toString().slice(0, WALL_CLOCK_LENGTH);
}
