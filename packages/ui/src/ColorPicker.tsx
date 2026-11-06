import {lazy, Suspense, useId} from 'react';
import type {CSSProperties} from 'react';

import {useLazyPicker} from '#/lazyPicker.ts';
import {ResetButton} from '#/ResetButton.tsx';
import {SWATCH_COLOR_VAR} from '#/theme/controlVars.ts';
import {colorPicker} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ColorPickerProps = {
  label: string;
  /** A color as six-digit hex, `#1f77b4`. */
  value: string;
  onChange: (value: string) => void;
  /** Where the author set it, which Reset goes back to. */
  defaultValue: string;
};

/*
 * Constants.
 */

/** Loaded apart from the page, so only a page with a color pays for the picker. */
const ColorPickerField = lazy(() =>
  loadColorPickerField().then(module => ({default: module.ColorPickerField}))
);

const HEX_COLOR = /^#[\da-f]{6}$/i;

/*
 * Components.
 */

/**
 * A color under its name: a swatch that opens a picker of saturation, brightness and hue, the hex,
 * which takes a typed one, and a reset. The field shows the color from the server's markup on, and a
 * press on its swatch before the page's code loads opens the picker once it has.
 */
export function ColorPicker({label, value, onChange, defaultValue}: ColorPickerProps) {
  const fieldId = useId();
  const labelId = `${fieldId}-label`;
  const {hostRef, isWanted, restingButton, pickerStart} = useLazyPicker(`${fieldId}-picker`, {
    name: 'Color picker',
    labelId,
    preload: loadColorPickerField
  });
  if (!HEX_COLOR.test(value)) {
    throw new Error(`The color "${label}" needs six-digit hex, such as #1f77b4, not "${value}".`);
  }
  const classes = colorPicker();
  // In capitals, as the picker's own hex field writes it, so the text doesn't change as it wakes.
  const resting = (
    <div className={classes.field} role="group" aria-labelledby={labelId}>
      <button className={classes.swatchButton} {...restingButton}>
        <span className={classes.swatch} style={{[SWATCH_COLOR_VAR]: value} as CSSProperties} />
      </button>
      <span className={classes.hex}>{value.toUpperCase()}</span>
    </div>
  );
  return (
    <div className={classes.root}>
      <span className={classes.label} id={labelId}>
        {label}
      </span>
      <div className={classes.line}>
        <div ref={hostRef}>
          <Suspense fallback={resting}>
            {isWanted ? (
              <ColorPickerField
                label={label}
                labelId={labelId}
                value={value}
                {...pickerStart}
                onChange={onChange}
              />
            ) : (
              resting
            )}
          </Suspense>
        </div>
        <ResetButton
          name={label}
          isAtDefault={value.toLowerCase() === defaultValue.toLowerCase()}
          className={classes.reset}
          onReset={() => onChange(defaultValue)}
        />
      </div>
    </div>
  );
}

/*
 * Helpers.
 */

function loadColorPickerField() {
  return import('#/ColorPickerField.tsx');
}
