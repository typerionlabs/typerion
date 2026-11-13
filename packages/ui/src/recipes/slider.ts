import {defineSlotRecipe} from '@pandacss/dev';

import {SLIDER_VARS, VALUE_BOX_VARS} from '#/theme/controlVars.ts';

/*
 * Constants.
 */

const THUMB = 'token(sizes.slider.thumb)';

const HALO = `var(${SLIDER_VARS.halo})`;

/** The code face an author control writes its name and value in. */
const CONTROL_TEXT = {fontFamily: 'code', fontSize: 'authorControl'} as const;

/** The line a native range input draws, in either engine's pseudo-element. */
const TRACK_LINE = {height: 'slider.track', borderRadius: 'pill', backgroundColor: 'border'} as const;

/** The round thumb, in the accent, ringed by the halo its slider's state sets. */
const THUMB_FACE = {
  width: 'slider.thumb',
  height: 'slider.thumb',
  borderRadius: 'circle',
  borderWidth: 'focusRing',
  borderStyle: 'solid',
  borderColor: 'surface',
  backgroundColor: 'accent',
  boxShadow: HALO,
  transitionProperty: 'box-shadow',
  transitionDuration: 'quick',
  transitionTimingFunction: 'out'
} as const;

const DISABLED_THUMB = {
  pointerEvents: 'none',
  _highContrast: {backgroundColor: 'text.disabled'}
} as const;

const DISABLED_RANGE = {
  cursor: 'default',
  touchAction: 'pan-y',
  pointerEvents: 'none',
  [SLIDER_VARS.halo]: 'none',
  '&::-webkit-slider-thumb': DISABLED_THUMB,
  '&::-moz-range-thumb': DISABLED_THUMB
} as const;

/**
 * A native range input drawn in the theme. The track is thin and the thumb round, so the input itself
 * is the target: WCAG 2.5.8's 24px with a mouse, and a finger's size on a touch screen. Its colors
 * already follow forced colors' system colors, so it keeps them.
 */
const RANGE_INPUT = {
  minWidth: '0',
  minHeight: 'pointerTarget',
  margin: '0',
  // A drag that starts on a thumb stays the slider's, however a finger drifts up or down.
  touchAction: 'none',
  appearance: 'none',
  backgroundColor: 'transparent',
  outline: 'none',
  forcedColorAdjust: 'none',
  [SLIDER_VARS.halo]: 'token(shadows.sliderThumb)',
  '&::-webkit-slider-runnable-track': TRACK_LINE,
  '&::-moz-range-track': TRACK_LINE,
  '&::-webkit-slider-thumb': {
    ...THUMB_FACE,
    appearance: 'none',
    marginTop: `calc((token(sizes.slider.track) - ${THUMB}) / 2)`,
    pointerEvents: 'auto'
  },
  '&::-moz-range-thumb': {...THUMB_FACE, pointerEvents: 'auto'},
  '&:focus-visible': {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'focusRing.offset',
    borderRadius: 'slider'
  },
  _pointerCoarse: {minHeight: 'touchTarget'}
} as const;

/*
 * Recipes.
 */

/**
 * A slider's name and typed value share its first line, and its track and reset the line under it, so
 * every slider is as wide as the others whatever width its value takes. On a touch screen a swipe that
 * starts on the track scrolls the page, and only a thumb drags.
 */
export const sliderRecipe = defineSlotRecipe({
  className: 'slider',
  jsx: ['Slider', 'RangeSlider'],
  slots: ['root', 'label', 'value', 'pair', 'valueBox', 'line', 'input', 'track', 'thumb', 'reset'],
  base: {
    root: {
      display: 'grid',
      gridTemplateColumns: 'minmax(0, 1fr) auto',
      alignItems: 'center',
      columnGap: 'authorControl.gap',
      rowGap: 'authorControl.name',
      minWidth: '0',
      // Room for a typed value's finger-sized target between its line and the reset below it.
      _pointerCoarse: {rowGap: 'authorControl.coarseGap'}
    },
    label: {
      ...CONTROL_TEXT,
      color: 'text',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap'
    },
    value: {...CONTROL_TEXT, color: 'accent', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'},
    pair: {
      ...CONTROL_TEXT,
      display: 'inline-flex',
      alignItems: 'baseline',
      gap: 'valueBox.pair',
      color: 'accent',
      whiteSpace: 'nowrap',
      // The last value's extended target needs room before the line's edge.
      _pointerCoarse: {paddingInlineEnd: 'valueBox.tapInline'}
    },
    // At rest it reads as a value, in the accent, with a dotted line under the characters shown to say
    // it takes typing. Its width fits the widest value it can hold, so typing moves nothing. The caret's
    // room hangs into the gap before it.
    valueBox: {
      ...CONTROL_TEXT,
      boxSizing: 'content-box',
      width: `calc(var(${VALUE_BOX_VARS.widest}) * 1ch + token(spacing.valueBox.caret))`,
      paddingBlock: '0',
      paddingBlockEnd: 'px',
      paddingInline: '0',
      marginBlock: '0',
      marginInlineEnd: '0',
      marginInlineStart: 'calc(-1 * token(spacing.valueBox.caret))',
      color: 'accent',
      fontVariantNumeric: 'tabular-nums',
      textAlign: 'end',
      backgroundColor: 'transparent',
      // In the content box rather than a border, so the padding that grows its target on a touch screen
      // never pulls the line into the next row.
      backgroundImage:
        'repeating-linear-gradient(to left, token(colors.accent) 0 1.5px, transparent 1.5px 3px)',
      backgroundSize: `calc(var(${VALUE_BOX_VARS.shown}) * 1ch) 1px`,
      backgroundRepeat: 'no-repeat',
      backgroundPosition: 'right bottom',
      backgroundOrigin: 'content-box',
      backgroundClip: 'content-box',
      borderStyle: 'none',
      borderRadius: '0',
      cursor: 'text',
      outline: 'none',
      '&:focus': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.offset',
        borderRadius: 'valueBox',
        backgroundImage: 'none'
      },
      _pointerCoarse: {
        fontSize: 'field',
        paddingBlock: 'valueBox.tapBlock',
        paddingInline: 'valueBox.tapInline',
        marginBlock: 'calc(-1 * token(spacing.valueBox.tapBlock))',
        marginInlineEnd: 'calc(-1 * token(spacing.valueBox.tapInline))',
        marginInlineStart: 'calc(-1 * (token(spacing.valueBox.tapInline) + token(spacing.valueBox.caret)))'
      },
      _disabled: {
        opacity: 'disabled',
        backgroundImage: 'none',
        cursor: 'default',
        _highContrast: {color: 'text.disabled'}
      }
    },
    line: {
      gridColumn: '1 / -1',
      display: 'flex',
      alignItems: 'center',
      gap: 'authorControl.gap',
      // A swipe that starts off a thumb scrolls the page.
      touchAction: 'pan-y'
    },
    // A mark across the track where the author set the slider, centred where the thumb would rest.
    input: {
      ...RANGE_INPUT,
      flex: '1',
      backgroundImage: 'linear-gradient(token(colors.text.muted), token(colors.text.muted))',
      backgroundSize: 'token(sizes.slider.mark.width) token(sizes.slider.mark.height)',
      backgroundRepeat: 'no-repeat',
      backgroundPosition: `calc(${THUMB} / 2 - token(sizes.slider.mark.width) / 2 + var(${SLIDER_VARS.defaultAt}) * (100% - ${THUMB} + token(sizes.slider.mark.width))) center`,
      '@media (hover: hover)': {
        '&:hover:not(:disabled)': {[SLIDER_VARS.halo]: 'token(shadows.halo.hover)'}
      },
      // Past the hover's. A finger's drag never makes the input `:active`, so the slider marks a held
      // thumb itself once its code has loaded.
      '&:not(:disabled):is(:active, [data-pressed])': {
        [SLIDER_VARS.halo]: 'token(shadows.halo.pressed)'
      },
      // Only the thumb takes a finger, so the track lets a swipe through to the page.
      _pointerCoarse: {...RANGE_INPUT._pointerCoarse, pointerEvents: 'none'},
      _disabled: {...DISABLED_RANGE, opacity: 'disabled'}
    },
    // The fill runs from one thumb's centre to the other's at every width, as gradient stops counted
    // from the track's left edge.
    track: {
      position: 'relative',
      flex: '1',
      minWidth: '0',
      minHeight: 'pointerTarget',
      touchAction: 'pan-y',
      forcedColorAdjust: 'none',
      backgroundImage: [
        `linear-gradient(to right, transparent ${computeThumbCentre(SLIDER_VARS.lowAt)}, token(colors.accent) ${computeThumbCentre(SLIDER_VARS.lowAt)}, token(colors.accent) ${computeThumbCentre(SLIDER_VARS.highAt)}, transparent ${computeThumbCentre(SLIDER_VARS.highAt)})`,
        'linear-gradient(token(colors.border), token(colors.border))'
      ].join(', '),
      backgroundSize: '100% token(sizes.slider.track)',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
      _pointerCoarse: {minHeight: 'touchTarget'},
      _disabled: {
        opacity: 'disabled',
        cursor: 'default',
        pointerEvents: 'none',
        _highContrast: {
          backgroundImage: 'linear-gradient(token(colors.text.disabled), token(colors.text.disabled))'
        }
      }
    },
    // The two native inputs lie over the track for the keyboard and screen readers. Before the page's
    // code loads, each thumb takes the pointer as a native slider's does. Once it has, the track takes a
    // mouse itself, so thumbs at one place can each be pulled out either way, while a finger still lands
    // on a thumb, so a swipe beside one scrolls.
    thumb: {
      ...RANGE_INPUT,
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      '&::-webkit-slider-runnable-track': {...TRACK_LINE, backgroundColor: 'transparent'},
      '&::-moz-range-track': {...TRACK_LINE, backgroundColor: 'transparent'},
      '@media (pointer: fine)': {
        '[data-hydrated] > &::-webkit-slider-thumb': {pointerEvents: 'none'},
        '[data-hydrated] > &::-moz-range-thumb': {pointerEvents: 'none'}
      },
      '@media (hover: hover)': {
        'div:hover > &:not(:disabled)': {[SLIDER_VARS.halo]: 'token(shadows.halo.hover)'}
      },
      '[data-dragging] > &:not(:disabled):focus': {[SLIDER_VARS.halo]: 'token(shadows.halo.pressed)'},
      _disabled: DISABLED_RANGE
    },
    // On a phone it ends its line, so the resets stand in one column.
    reset: {narrowDown: {marginInlineStart: 'auto'}}
  }
});

/*
 * Helpers.
 */

/** A thumb's centre, `at` of the way along a track, which it travels from half a thumb in at each end. */
function computeThumbCentre(at: string): string {
  return `calc(${THUMB} / 2 + var(${at}) * (100% - ${THUMB}))`;
}
