/*
 * Constants.
 */

const CLOSED_SCALE = 'scale(0.98)';
const OPEN_SCALE = 'scale(1)';
const CLOSED = {opacity: 'hidden', transform: CLOSED_SCALE} as const;
const STILL = {
  transition: 'none',
  transform: OPEN_SCALE,
  '&[data-entering], &[data-exiting]': {transform: OPEN_SCALE}
} as const;

/** Entry and exit change only the painted surface, never its layout or hit area. */
export const DIALOG_MOTION = {
  opacity: 'visible',
  transform: OPEN_SCALE,
  transition:
    'opacity token(durations.dialog) token(easings.reveal), transform token(durations.dialog) token(easings.dialog)',
  '&[data-entering]': CLOSED,
  '&[data-exiting]': {
    ...CLOSED,
    transitionTimingFunction: 'dialog',
    pointerEvents: 'none'
  },
  _motionReduce: STILL
} as const;

/** The backdrop remains on screen for the dialog's exit without intercepting the next press. */
export const BACKDROP_MOTION = {
  opacity: 'visible',
  transition: 'opacity token(durations.dialog) token(easings.dialog)',
  '&[data-entering]': {opacity: 'hidden'},
  '&[data-exiting]': {opacity: 'hidden', pointerEvents: 'none'},
  _motionReduce: {transition: 'none'}
} as const;

/** React Aria marks warm tooltip swaps so their surfaces appear without a second animation. */
export const TOOLTIP_MOTION = {
  opacity: 'visible',
  transform: OPEN_SCALE,
  transformOrigin: 'var(--trigger-anchor-point)',
  transition:
    'opacity token(durations.tooltip) token(easings.reveal), transform token(durations.tooltip) token(easings.tooltipScale)',
  '&[data-entering], &[data-exiting]': CLOSED,
  '&[data-instant]': {transition: 'none'},
  _motionReduce: STILL
} as const;
