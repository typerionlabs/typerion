import {defineSlotRecipe} from '@pandacss/dev';

import {TOUCH_REACH} from '#/theme/touchReach.ts';

/*
 * Constants.
 */

/**
 * An author control's frame: its label row above its field. On a touch screen the row's targets reach
 * past its line, so the field stands a typed value's reach below it.
 */
export const CONTROL_STACK = {
  display: 'flex',
  flexDirection: 'column',
  rowGap: 'authorControl.name',
  minWidth: '0',
  _pointerCoarse: {rowGap: 'authorControl.coarseGap'}
} as const;

/**
 * An author control's name, in the code face, as the cell that declared it writes it. It is read whole:
 * a name longer than its row wraps rather than being cut short.
 */
const CONTROL_NAME = {
  minWidth: '0',
  fontFamily: 'code',
  fontSize: 'authorControl',
  color: 'text',
  overflowWrap: 'anywhere'
} as const;

/**
 * A label row as tall as a small button, so the fields of controls side by side start on one line
 * whether or not a control has a Reset.
 */
export const CONTROL_HEAD = {
  display: 'flex',
  alignItems: 'center',
  gap: 'authorControl.gap',
  minHeight: 'control.sm',
  minWidth: '0'
} as const;

/*
 * Recipes.
 */

/** Every author control's label row: its name at the start, and its value and Reset at the end. */
export const controlHeadRecipe = defineSlotRecipe({
  className: 'control-head',
  jsx: ['ControlHead'],
  slots: ['stack', 'root', 'name', 'end', 'toggle'],
  base: {
    stack: CONTROL_STACK,
    // An end too wide for its column, such as a range of long numbers beside its Reset, takes a line
    // of its own below the name, and wraps its Reset under its values, rather than widen the page.
    root: {...CONTROL_HEAD, flexWrap: 'wrap', _pointerCoarse: {rowGap: 'authorControl.coarseGap'}},
    // As wide as its words, so a value and Reset that leave it too little room drop under it instead.
    name: {...CONTROL_NAME, flex: '1 1 auto'},
    end: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 'authorControl.gap',
      minWidth: '0',
      marginInlineStart: 'auto',
      _pointerCoarse: {rowGap: 'authorControl.coarseReset'}
    },
    // A switch is a label row of its own, its toggle at the row's end, so its name shares a line with
    // the names beside it. On a touch screen the whole row reaches a finger's size past its line.
    toggle: {
      ...CONTROL_HEAD,
      position: 'relative',
      justifyContent: 'space-between',
      cursor: 'default',
      _pointerCoarse: {'&::after': TOUCH_REACH}
    }
  }
});
