import {useEffect, useEffectEvent, useId} from 'react';
import type {CSSProperties} from 'react';

import {takeEarlyInput, useEarlyInput} from '#/earlyInput.ts';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {SWATCH_COLOR_VAR} from '#/theme/controlVars.ts';
import type {ControlAvailability, ControlInteraction} from '#/types/controls.ts';
import {choicePills} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type PillOption = {
  readonly value: string;
  readonly label: string;
  readonly icon?: Glyph;
  /** A series' color beside the words, as a chart draws the series, in any CSS color. */
  readonly swatch?: string;
};

/** One option picked, as radios, or any number, as checkboxes. */
export type ChoicePillsProps = {label: string; options: readonly PillOption[]} & (
  | ({selectionMode: 'single'; value: string} & ControlInteraction<(value: string) => void>)
  | ({selectionMode: 'multiple'; value: readonly string[]} & ControlInteraction<
      (value: readonly string[]) => void
    >)
);

type GroupProps<Value> = {
  groupId: string;
  options: readonly PillOption[];
  value: Value;
  onChange: ((value: Value) => void) | undefined;
  availability: ControlAvailability;
};

type PillsProps = {
  groupId: string;
  options: readonly PillOption[];
  readIsPicked: (option: PillOption) => boolean;
  onFlip: (option: PillOption, isPicked: boolean) => void;
  inputType: 'radio' | 'checkbox';
};

/*
 * Components.
 */

/**
 * Options as pills under their name, each a native radio or checkbox, so the group reads as one with the
 * arrow keys and a screen reader says what each pick does. It works from the server's markup, before
 * the page's code loads, and a pick made then is adopted on hydration, given `EARLY_INPUT_SCRIPT`.
 */
export function ChoicePills(props: ChoicePillsProps) {
  const groupId = useId();
  const unknown = [props.value].flat().filter(value => !props.options.some(option => option.value === value));
  if (unknown.length > 0) {
    throw new Error(`"${unknown.join('", "')}" is none of the options of "${props.label}".`);
  }
  const classes = choicePills();
  const isDisabled = props.isDisabled === true;
  const availability = isDisabled ? 'disabled' : 'enabled';
  return (
    <fieldset className={classes.root} disabled={isDisabled}>
      <legend className={classes.legend}>{props.label}</legend>
      {props.selectionMode === 'single' ? (
        <SinglePills
          groupId={groupId}
          options={props.options}
          value={props.value}
          onChange={props.onChange}
          availability={availability}
        />
      ) : (
        <MultiplePills
          groupId={groupId}
          options={props.options}
          value={props.value}
          onChange={props.onChange}
          availability={availability}
        />
      )}
    </fieldset>
  );
}

function SinglePills({groupId, options, value, onChange, availability}: GroupProps<string>) {
  const pick = (picked: string): void => {
    if (availability === 'enabled' && picked !== value) {
      onChange?.(picked);
    }
  };
  useEarlyInput(
    groupId,
    early => {
      if (options.some(option => option.value === early)) {
        pick(early);
      }
    },
    availability
  );
  return (
    <Pills
      groupId={groupId}
      options={options}
      inputType="radio"
      readIsPicked={option => option.value === value}
      onFlip={option => pick(option.value)}
    />
  );
}

/** Each pill turns on and off by itself. The picks go back in the options' order. */
function MultiplePills({groupId, options, value, onChange, availability}: GroupProps<readonly string[]>) {
  const flip = (changes: ReadonlyMap<string, boolean>): void => {
    if (availability === 'disabled') {
      return;
    }
    const picked = options
      .map(option => option.value)
      .filter(option => changes.get(option) ?? value.includes(option));
    onChange?.(picked);
  };
  // Every pill a reader flipped before the page's code loaded, adopted at once on hydration. Each record
  // is taken even while disabled, so enabling the pills later never replays it.
  const adoptEarlyInput = useEffectEvent(() => {
    const changes = new Map(
      options.flatMap((option, index) => {
        const early = takeEarlyInput(computePillId(groupId, index));
        return early === undefined ? [] : [[option.value, early === 'true'] as const];
      })
    );
    if (changes.size > 0) {
      flip(changes);
    }
  });
  useEffect(() => {
    adoptEarlyInput();
  }, []);
  return (
    <Pills
      groupId={groupId}
      options={options}
      inputType="checkbox"
      readIsPicked={option => value.includes(option.value)}
      onFlip={(option, isPicked) => flip(new Map([[option.value, isPicked]]))}
    />
  );
}

function Pills({groupId, options, readIsPicked, onFlip, inputType}: PillsProps) {
  const classes = choicePills();
  return (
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
  );
}

/*
 * Helpers.
 */

function computePillId(groupId: string, index: number): string {
  return `${groupId}-${index}`;
}
