import {formatControlValue} from '@typerionlabs/format/numbers';
import {useLayoutEffect, useRef} from 'react';
import type {CSSProperties} from 'react';
import {Input, useLocale} from 'react-aria-components';

import {EARLY_VALUE_COMMIT_ATTRIBUTE, takeEarlyValueCommit, useEarlyInput} from '#/earlyInput.ts';
import {formatControlInput, parseLocaleNumber, readReaderLocale, SERVER_LOCALE} from '#/numberText.ts';
import {VALUE_BOX_VARS} from '#/theme/controlVars.ts';
import type {ControlInteraction} from '#/types/controls.ts';

/*
 * Constants.
 */

const EARLY_COMMIT_PROPS = {[EARLY_VALUE_COMMIT_ATTRIBUTE]: ''};

/*
 * Components.
 */

/**
 * A number a reader types, shown formatted until the box takes focus, then as the reader writes it.
 * Enter or leaving the box takes the number, held to the bounds, and Escape puts back the one there was.
 * Text that isn't a number puts it back too, so the box never holds what its control doesn't. Typed
 * before the page's code loaded, it is read once the page hydrates.
 */
export function ValueBox({
  id,
  value,
  name,
  min,
  max,
  className,
  onCommit,
  isDisabled = false
}: {
  id: string;
  value: number;
  name: string;
  min: number;
  max: number;
  className: string;
} & ControlInteraction<(value: number) => void, 'onCommit'>) {
  const {locale} = useLocale();
  const shown = formatControlValue(value, locale);
  const typing = formatControlInput(value, locale);
  const inputRef = useRef<HTMLInputElement>(null);
  const phase = useRef<'initial' | 'editing' | 'committed'>('initial');
  // Native text survives a synchronous parent render before the input handler has read it.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input === null) {
      return;
    }
    if (isDisabled) {
      phase.current = 'committed';
    } else if (phase.current === 'initial') {
      phase.current = document.activeElement === input ? 'editing' : 'committed';
    }
    if (phase.current === 'committed' && input.value !== shown) {
      input.value = shown;
    }
  }, [shown, isDisabled]);
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input === null) {
      return;
    }
    const beginEditing = (): void => {
      if (!input.disabled) {
        phase.current = 'editing';
      }
    };
    input.addEventListener('beforeinput', beginEditing);
    return () => input.removeEventListener('beforeinput', beginEditing);
  }, []);
  const commit = (text: string, textLocale: string): void => {
    if (isDisabled) {
      return;
    }
    phase.current = 'committed';
    if (inputRef.current !== null) {
      inputRef.current.value = shown;
    }
    const typed = parseLocaleNumber(text, textLocale);
    if (typed !== undefined) {
      onCommit?.(Math.min(max, Math.max(min, typed)));
    }
  };
  // Typed before the page's code loaded, so in the reader's own locale, while the page still writes in
  // the server's. A box still being typed in keeps the text as it is, for the reader to finish.
  useEarlyInput(
    id,
    early => {
      const input = inputRef.current;
      const committed = takeEarlyValueCommit(id);
      if (input !== null && document.activeElement === input && early !== committed) {
        if (committed !== undefined) {
          commit(committed, readReaderLocale());
        }
        phase.current = 'editing';
        input.value = early;
        return;
      }
      commit(early, readReaderLocale());
    },
    isDisabled ? 'disabled' : 'enabled'
  );
  // Sized from the server's text and the reader's, the longer, so the box keeps its width as it wakes.
  const widest = Math.max(
    ...[min, max, value].map(bound =>
      Math.max(formatControlValue(bound, SERVER_LOCALE).length, formatControlValue(bound, locale).length)
    )
  );
  const sizeVars = {[VALUE_BOX_VARS.shown]: String(shown.length), [VALUE_BOX_VARS.widest]: String(widest)};
  return (
    <Input
      {...EARLY_COMMIT_PROPS}
      className={className}
      id={id}
      ref={inputRef}
      type="text"
      disabled={isDisabled}
      // A range below zero needs a minus, which a phone's decimal pad lacks.
      inputMode={min >= 0 ? 'decimal' : 'text'}
      autoComplete="off"
      spellCheck={false}
      aria-label={`${name}, typed`}
      size={widest + 1}
      style={sizeVars as CSSProperties}
      defaultValue={shown}
      onFocus={event => {
        if (isDisabled) {
          return;
        }
        // React replays a focus that came while the page woke, after the typing it hydrated in time to
        // hear. That typing stays, and isn't selected.
        const isEditing = phase.current === 'editing';
        phase.current = 'editing';
        if (isEditing || event.currentTarget.value !== shown) {
          return;
        }
        event.currentTarget.value = typing;
        event.currentTarget.select();
      }}
      onChange={() => {
        if (!isDisabled) {
          phase.current = 'editing';
        }
      }}
      onBlur={event => commit(event.currentTarget.value, locale)}
      onKeyDown={event => {
        if (isDisabled) {
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          commit(event.currentTarget.value, locale);
        }
        if (event.key === 'Escape') {
          phase.current = 'editing';
          event.currentTarget.value = typing;
        }
      }}
    />
  );
}
