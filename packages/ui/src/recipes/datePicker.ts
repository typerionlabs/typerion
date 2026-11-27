import {defineSlotRecipe} from '@pandacss/dev';

import {ACTIVE_FEEDBACK, ACTIVE_HOVER_FEEDBACK, HOVER_FEEDBACK, PRESSED_FEEDBACK} from '#/theme/tints.ts';
import {TOUCH_REACH} from '#/theme/touchReach.ts';

/*
 * Constants.
 */

const FOCUS_RING = {
  outlineWidth: 'focusRing',
  outlineStyle: 'solid',
  outlineColor: 'focusRing',
  outlineOffset: 'focusRing.field'
} as const;

/** A square button on the field or the calendar, in the accent, so it reads apart from the digits. */
const CALENDAR_BUTTON = {
  display: 'inline-grid',
  placeItems: 'center',
  flexShrink: '0',
  width: 'pickerButton',
  height: 'pickerButton',
  padding: '0',
  color: 'accent',
  backgroundColor: 'transparent',
  borderStyle: 'none',
  borderRadius: 'pickerButton',
  outline: 'none',
  _nativeHover: {'&:not(:disabled)': HOVER_FEEDBACK},
  _hover: HOVER_FEEDBACK,
  _pressed: ACTIVE_FEEDBACK,
  _pressing: {...PRESSED_FEEDBACK, color: 'text'},
  _expanded: ACTIVE_FEEDBACK,
  _activeHover: ACTIVE_HOVER_FEEDBACK,
  '&:focus-visible': FOCUS_RING,
  _disabled: {cursor: 'default', _highContrast: {color: 'text.disabled'}},
  // It keeps its face on a touch screen, and reaches a finger's size past it.
  _pointerCoarse: {position: 'relative', '&::after': TOUCH_REACH}
} as const;

/** A range's line too narrow for its field and its reset side by side, as on a phone. */
const RANGE_STACKED = '@/dateRangeStackDown';

/** A date and time's line too narrow for its field and its reset side by side. */
const DATE_TIME_STACKED = '@/dateTimeStackDown';

/*
 * Recipes.
 */

/**
 * A date's field under its name: its digits and its calendar button in one box drawn as a text box is,
 * then the calendar it opens. The field fills a narrow line, keeping the resting field and the picker
 * that wakes in its place the same size. Its own container stacks the digits where the line is too
 * narrow, whatever the page around it.
 */
export const datePickerRecipe = defineSlotRecipe({
  className: 'date-picker',
  jsx: ['DatePicker', 'DateRangePicker'],
  slots: [
    'root',
    'label',
    'line',
    'field',
    'group',
    'input',
    'segment',
    'dash',
    'calendarButton',
    'zone',
    'navButton',
    'reset',
    'header',
    'heading',
    'grid',
    'weekday',
    'cell'
  ],
  base: {
    root: {display: 'grid', rowGap: 'authorControl.name', minWidth: '0'},
    label: {
      overflow: 'hidden',
      fontFamily: 'code',
      fontSize: 'authorControl',
      color: 'text',
      whiteSpace: 'nowrap',
      textOverflow: 'ellipsis'
    },
    line: {
      display: 'flex',
      alignItems: 'center',
      gap: 'authorControl.gap',
      minWidth: '0',
      containerType: 'inline-size',
      narrowDown: {gap: 'pickerField.gap'}
    },
    field: {minWidth: '0', narrowDown: {flex: '1'}},
    group: {
      boxSizing: 'border-box',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 'pickerField.gap',
      width: 'pickerField.date',
      maxWidth: '100%',
      narrowDown: {width: '100%'},
      paddingBlock: 'pickerField.block',
      paddingInlineStart: 'pickerField.inline',
      paddingInlineEnd: 'pickerField.block',
      fontFamily: 'body',
      fontSize: 'pickerField',
      lineHeight: 'tip',
      fontVariantNumeric: 'tabular-nums',
      color: 'text',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'border',
      borderRadius: 'pickerField',
      // React Aria's mark, so a focused resting button rings alone, as any button does.
      '&[data-focus-within]': {...FOCUS_RING, borderColor: 'accent'},
      // A typed day outside the bounds, which stays unsent until it's changed.
      '&[data-invalid]': {borderColor: 'danger'},
      // Faded as a whole, so it reads as unavailable on a touch screen too.
      _disabled: {opacity: 'disabled', _highContrast: {color: 'text.disabled', borderColor: 'text.disabled'}},
      _moreContrast: {borderWidth: 'control.more'},
      _pointerCoarse: {minHeight: 'touchTarget', fontSize: 'field'}
    },
    // Each part is its own box in the row, which would drop the space a separator such as ', ' ends in.
    input: {display: 'inline-flex', whiteSpace: 'pre'},
    // Each digit group is a target, so it keeps WCAG 2.5.8's minimum on any pointer, however short its text.
    segment: {
      minWidth: 'pointerTarget',
      minHeight: 'pointerTarget',
      textAlign: 'center',
      paddingInline: 'pickerField.segment',
      borderRadius: 'dateSegment',
      outline: 'none',
      caretColor: 'transparent',
      '&[data-type="literal"]': {minWidth: '0', minHeight: '0', paddingInline: '0'},
      '&[data-placeholder]': {color: 'text.muted'},
      _focus: {color: 'onAccent', backgroundColor: 'accent', _highContrast: {forcedColorAdjust: 'none'}}
    },
    dash: {paddingInline: 'pickerField.dash', color: 'text.muted'},
    calendarButton: {...CALENDAR_BUTTON, marginInlineStart: 'auto'},
    navButton: CALENDAR_BUTTON,
    zone: {fontFamily: 'code', fontSize: 'authorControl', color: 'text.muted', whiteSpace: 'nowrap'},
    // On a phone it ends its line, so the resets stand in one column.
    reset: {narrowDown: {marginInlineStart: 'auto'}},
    header: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 'pickerField.gap',
      marginBlockEnd: 'calendar.header'
    },
    // Takes the room between Previous and Next, so neither moves as the month's name changes length.
    heading: {
      flex: '1',
      margin: '0',
      textAlign: 'center',
      fontFamily: 'body',
      fontSize: 'calendar.heading',
      fontWeight: 'semibold'
    },
    grid: {
      borderCollapse: 'separate',
      borderSpacing: 'calendar.gap',
      fontFamily: 'body',
      fontSize: 'calendar.day',
      fontVariantNumeric: 'tabular-nums'
    },
    weekday: {
      paddingBlockEnd: 'calendar.header',
      fontSize: 'calendar.weekday',
      fontWeight: 'regular',
      color: 'text.muted'
    },
    // Today is bold in the accent, the picked day filled in it, a day of another month faint, and a day
    // outside the bounds struck through, so each reads apart without color alone.
    cell: {
      display: 'grid',
      placeItems: 'center',
      width: 'calendarDay',
      height: 'calendarDay',
      borderRadius: 'circle',
      outline: 'none',
      // A press shows as the day's own pressed fill, so a phone's tap flash would only add to it.
      WebkitTapHighlightColor: 'transparent',
      '&[data-today]': {fontWeight: 'semibold', color: 'accent'},
      '&[data-outside-month]': {color: 'text.muted', opacity: 'outsideMonth'},
      // React Aria marks another month's days disabled too, and they are faint rather than struck.
      '&[data-unavailable], &[data-disabled]:not([data-outside-month])': {
        color: 'text.muted',
        textDecoration: 'line-through'
      },
      // Inside the circle, so the ring stays within the day's own space.
      _focusVisible: {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.inside'
      },
      _hover: {bgGradient: 'hoverTint'},
      '&[data-pressed]:not([data-selected])': {backgroundColor: 'calendar.pressed'},
      // Forced colors would hide its number on the plate they draw behind text. Its colors are system
      // colors there already.
      '&[data-selected]': {
        color: 'onAccent',
        backgroundColor: 'accent',
        bgImage: 'none',
        _highContrast: {forcedColorAdjust: 'none'}
      },
      // The ring inside a filled day is the page's color, which shows on the accent.
      '&[data-selected][data-focus-visible]': {outlineColor: 'page'},
      // A day a press can't pick shows no hover, since hover promises a pick.
      '&[data-disabled], &[data-unavailable]': {_hover: {bgImage: 'none'}}
    }
  },
  variants: {
    kind: {
      date: {},
      dateRange: {
        group: {
          width: 'pickerField.dateRange',
          justifyContent: 'flex-start',
          narrowDown: {width: '100%'},
          [RANGE_STACKED]: {
            display: 'grid',
            gridTemplateColumns: '1fr auto',
            narrow: {width: 'pickerField.date'}
          }
        },
        // Stacking says what the dash would.
        dash: {[RANGE_STACKED]: {display: 'none'}},
        // Beside both days, which flow down the first column, the end under the start.
        calendarButton: {[RANGE_STACKED]: {gridRow: '1 / span 2', gridColumn: '2'}},
        cell: {
          '&[data-selected]:not([data-selection-start], [data-selection-end])': {
            color: 'text',
            backgroundColor: 'calendar.between'
          }
        }
      },
      datetime: {
        group: {
          width: 'pickerField.dateTime',
          narrowDown: {width: '100%'},
          [DATE_TIME_STACKED]: {narrow: {width: 'pickerField.date'}}
        },
        // The time goes under the day: the separator of no width before the hour takes a line of its
        // own, so the time starts the next one whole.
        input: {
          [DATE_TIME_STACKED]: {
            flexWrap: 'wrap',
            '& [data-type="literal"]:has(+ [data-type="hour"])': {flexBasis: '100%', height: '0'}
          }
        }
      }
    }
  },
  defaultVariants: {kind: 'date'},
  // Its components pick the kind at run time, which static extraction can't see.
  staticCss: ['*']
});
