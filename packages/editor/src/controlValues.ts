import type {ControlDescriptor, ControlValue} from '@typerionlabs/runtime';
import {checkIsControlValue, describeFileChoice} from '@typerionlabs/runtime';

/*
 * Constants.
 */

/** Whether a value is in the form a change to each kind of control crosses in. */
const VALUE_FORMS: Readonly<
  Record<Exclude<ControlDescriptor['kind'], 'play' | 'file' | 'chartPick'>, (value: ControlValue) => boolean>
> = {
  slider: checkIsNumber,
  number: checkIsNumber,
  button: checkIsNumber,
  toggle: value => typeof value === 'boolean',
  text: checkIsText,
  date: checkIsText,
  datetime: checkIsText,
  color: checkIsText,
  choice: checkIsText,
  range: value => checkIsPair(value, 'number'),
  dateRange: value => checkIsPair(value, 'string'),
  multiselect: value => Array.isArray(value) && value.every(picked => typeof picked === 'string')
};

/*
 * Helpers.
 */

/**
 * `control` drawn at `value`, in the form a change crosses in. A value of another kind's form leaves
 * the control as it was, since the runtime only sends one its control could hold.
 */
export function applyControlValue(control: ControlDescriptor, value: ControlValue): ControlDescriptor {
  if (control.kind === 'chartPick') {
    if (typeof value !== 'object' || !('pick' in value) || !checkIsControlValue(control, value)) {
      return control;
    }
    return {...control, value: value.pick};
  }
  if (control.kind === 'file') {
    if (
      typeof value !== 'object' ||
      !('files' in value) ||
      value.key !== control.key ||
      value.revision < control.revision
    ) {
      return control;
    }
    return {...control, ...describeFileChoice(value)};
  }
  if (control.kind === 'play') {
    if (typeof value === 'object' && !Array.isArray(value) && 'isPlaying' in value) {
      return {...control, isPlaying: value.isPlaying};
    }
    return control;
  }
  // The form check above holds the value to the control's own kind.
  return VALUE_FORMS[control.kind](value) ? ({...control, value} as ControlDescriptor) : control;
}

function checkIsNumber(value: ControlValue): boolean {
  return typeof value === 'number';
}

function checkIsText(value: ControlValue): boolean {
  return typeof value === 'string';
}

function checkIsPair(value: ControlValue, kind: 'number' | 'string'): boolean {
  return Array.isArray(value) && value.length === 2 && value.every(end => typeof end === kind);
}
