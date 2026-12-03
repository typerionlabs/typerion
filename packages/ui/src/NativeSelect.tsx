import {useEffect, useId, useRef} from 'react';
import type {ComponentProps, Ref} from 'react';

import {ControlHead} from '#/ControlHead.tsx';
import {useEarlyInput} from '#/earlyInput.ts';
import {Spinner} from '#/Spinner.tsx';
import {controlHead, nativeSelect} from '#styled-system/recipes/index.js';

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

type MenuSizing = 'content' | 'fill' | 'selected';

export type VersionSelectProps = NativeSelectProps & {
  isReady: boolean;
  isPending: boolean;
  onIntent: (intent: 'hover' | 'press') => void;
  descriptionId: string;
  ref?: Ref<HTMLSelectElement>;
};

type MenuInteraction = Pick<
  ComponentProps<'select'>,
  'onPointerDown' | 'onKeyDown' | 'onPointerEnter' | 'onPointerLeave' | 'onWheel' | 'ref'
> & {
  isPending?: boolean;
  descriptionId?: string;
};

/*
 * Constants.
 */

const VERSION_HOVER_DWELL_MS = 200;

/*
 * Components.
 */

/**
 * A menu of `options` under its label, as wide as its longest option, drawn as the platform's own picker
 * so it works from the server's markup, before the page's code loads. A pick made then is adopted on
 * hydration, given `EARLY_INPUT_SCRIPT`.
 */
export function NativeSelect(props: NativeSelectProps) {
  const selectId = useMenuId(props);
  const classes = nativeSelect();
  return (
    <div className={classes.root}>
      <label className={classes.label} htmlFor={selectId}>
        {props.label}
      </label>
      <Menu {...props} selectId={selectId} sizing="content" />
    </div>
  );
}

/** An author's menu: a `NativeSelect` under its control's label row, filling the width it's given. */
export function ControlSelect(props: NativeSelectProps) {
  const selectId = useMenuId(props);
  const head = controlHead();
  return (
    <div className={head.stack}>
      <ControlHead
        name={
          <label className={head.name} htmlFor={selectId}>
            {props.label}
          </label>
        }
      />
      <Menu {...props} selectId={selectId} sizing="fill" />
    </div>
  );
}

/** An intent-loaded version picker that keeps its pinned value and indicator in fixed places. */
export function VersionSelect({
  isReady,
  isPending,
  onIntent,
  descriptionId,
  ref,
  ...props
}: VersionSelectProps) {
  const selectId = useMenuId(props);
  const hoverTimer = useRef<number | undefined>(undefined);
  const cancelHover = (): void => clearTimeout(hoverTimer.current);
  useEffect(() => cancelHover, []);
  return (
    <Menu
      {...props}
      ref={ref}
      selectId={selectId}
      sizing="selected"
      isPending={isPending}
      descriptionId={descriptionId}
      onPointerEnter={event => {
        if (event.pointerType === 'mouse' && !isReady) {
          hoverTimer.current = window.setTimeout(() => onIntent('hover'), VERSION_HOVER_DWELL_MS);
        }
      }}
      onPointerLeave={cancelHover}
      onPointerDown={event => {
        cancelHover();
        if (!isReady || isPending) {
          event.preventDefault();
          event.currentTarget.focus();
          onIntent('press');
        }
      }}
      onKeyDown={event => {
        if (
          (!isReady || isPending) &&
          ['Enter', ' ', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
        ) {
          event.preventDefault();
          onIntent('press');
        }
      }}
    />
  );
}

function Menu({
  selectId,
  label,
  value,
  onChange,
  options,
  isDisabled = false,
  name,
  sizing,
  isPending = false,
  descriptionId,
  ...interaction
}: NativeSelectProps & {selectId: string; sizing: MenuSizing} & MenuInteraction) {
  const classes = nativeSelect({sizing});
  const chosen = options.find(option => option.value === value);
  const disabledMark = isDisabled ? '' : undefined;
  if (chosen === undefined) {
    throw new Error(`"${value}" is none of the options of the menu "${label}".`);
  }
  return (
    <span className={classes.holder} data-disabled={disabledMark} data-pending={isPending || undefined}>
      {(sizing === 'selected' ? [{value, label: value}] : options).map(option => (
        <span className={classes.sizer} aria-hidden="true" key={option.value}>
          {option.label}
        </span>
      ))}
      <select
        {...interaction}
        aria-label={sizing === 'selected' ? label : undefined}
        aria-describedby={descriptionId}
        aria-busy={isPending || undefined}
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
      {isPending && (
        <span className={classes.pending}>
          <Spinner />
        </span>
      )}
    </span>
  );
}

/*
 * Hooks.
 */

/** The menu's id, under which a pick made before hydration is adopted. */
function useMenuId({options, onChange, isDisabled = false}: NativeSelectProps): string {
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
  return selectId;
}
