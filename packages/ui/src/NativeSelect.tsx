import {useId} from 'react';

import {useEarlyInput} from '#/earlyInput.ts';
import {nativeSelect} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SelectOption = {value: string; label: string};

export type NativeSelectProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  isDisabled?: boolean;
  name?: string;
};

/*
 * Components.
 */

/**
 * A menu of `options` under its label, drawn as the platform's own picker so it works from the server's
 * markup, before the page's code loads. A pick made then is adopted on hydration, given `EARLY_INPUT_SCRIPT`.
 */
export function NativeSelect({label, value, onChange, options, isDisabled = false, name}: NativeSelectProps) {
  const selectId = useId();
  useEarlyInput(
    selectId,
    earlyValue => {
      if (options.some(option => option.value === earlyValue)) {
        onChange(earlyValue);
      }
    },
    isDisabled ? 'disabled' : 'enabled'
  );
  const classes = nativeSelect();
  const chosen = options.find(option => option.value === value);
  const disabledMark = isDisabled ? '' : undefined;
  if (chosen === undefined) {
    throw new Error(`"${value}" is none of the options of the menu "${label}".`);
  }
  return (
    <div className={classes.root}>
      <label className={classes.label} htmlFor={selectId}>
        {label}
      </label>
      <span className={classes.holder} data-disabled={disabledMark}>
        {options.map(option => (
          <span className={classes.sizer} aria-hidden="true" key={option.value}>
            {option.label}
          </span>
        ))}
        <select
          className={classes.select}
          id={selectId}
          name={name}
          value={value}
          disabled={isDisabled}
          onChange={event => onChange(event.currentTarget.value)}
        >
          {options.map(option => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className={classes.shown} aria-hidden="true" data-disabled={disabledMark}>
          {chosen.label}
        </span>
      </span>
    </div>
  );
}
