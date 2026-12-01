import type {CSSProperties} from 'react';

import type {PillOption} from '#/ChoicePills.tsx';
import {Icon} from '#/Icon.tsx';
import {SWATCH_COLOR_VAR} from '#/theme/controlVars.ts';
import type {ControlAvailability} from '#/types/controls.ts';
import {choicePills, controlHead} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

export function Pills({
  label,
  groupId,
  options,
  value,
  availability,
  readIsPicked,
  onFlip,
  inputType
}: {
  label: string;
  groupId: string;
  options: readonly PillOption[];
  value: string | readonly string[];
  availability: ControlAvailability;
  readIsPicked: (option: PillOption) => boolean;
  onFlip: (option: PillOption, isPicked: boolean) => void;
  inputType: 'radio' | 'checkbox';
}) {
  const unknown = [value].flat().filter(pick => !options.some(option => option.value === pick));
  if (unknown.length > 0) {
    throw new Error(`"${unknown.join('", "')}" is none of the options of "${label}".`);
  }
  const classes = choicePills();
  return (
    <fieldset className={classes.root} disabled={availability === 'disabled'}>
      <legend className={classes.legend}>
        <span className={controlHead().name}>{label}</span>
      </legend>
      <div className={classes.pills}>
        {options.map((option, index) => (
          <label className={classes.pill} key={option.value}>
            <input
              className={classes.input}
              id={computePillId(groupId, index)}
              type={inputType}
              name={inputType === 'radio' ? groupId : undefined}
              value={option.value}
              checked={readIsPicked(option)}
              onChange={event => onFlip(option, event.currentTarget.checked)}
            />
            <span className={classes.face}>
              {option.icon === undefined ? undefined : (
                <Icon glyph={option.icon} size="label" className={classes.icon} />
              )}
              {option.swatch === undefined ? undefined : (
                <span
                  className={classes.swatch}
                  style={{[SWATCH_COLOR_VAR]: option.swatch} as CSSProperties}
                  aria-hidden="true"
                />
              )}
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/*
 * Helpers.
 */

export function computePillId(groupId: string, index: number): string {
  return `${groupId}-${index}`;
}
