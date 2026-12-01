import {defineSlotRecipe} from '@pandacss/dev';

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

/** An author control's name, in the code face, as the cell that declared it writes it. */
export const CONTROL_NAME = {
  minWidth: '0',
  overflow: 'hidden',
  fontFamily: 'code',
  fontSize: 'authorControl',
  color: 'text',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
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
  slots: ['stack', 'root', 'name', 'end'],
  base: {
    stack: CONTROL_STACK,
    root: CONTROL_HEAD,
    name: CONTROL_NAME,
    end: {
      display: 'flex',
      alignItems: 'center',
      gap: 'authorControl.gap',
      flexShrink: '0',
      marginInlineStart: 'auto'
    }
  }
});
