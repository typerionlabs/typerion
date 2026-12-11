import {useEffect, useEffectEvent, useId, useRef, useState} from 'react';
import type {ChangeEvent, MouseEvent, ReactNode} from 'react';

import type {ButtonLook} from '#/Button.tsx';
import {computeChoice} from '#/fileChoice.ts';
import type {FileCount} from '#/fileChoice.ts';
import type {ControlAvailability, ControlInteraction} from '#/types/controls.ts';
import {useDialogFence} from '#/useAvailabilityFence.ts';
import {css, cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type FileChoiceProps = {
  /** The types it takes, as file extensions such as `.csv` or MIME types such as `image/*`. */
  accept: readonly string[];
  count: FileCount;
  /** Why files of a type it takes are still turned away, such as being too large to read. */
  checkFiles?: (files: readonly File[]) => string | undefined;
  /** Refuses the whole picker, paste or drop batch before type filtering or choosing its first file. */
  checkSelection?: (files: readonly File[]) => string | undefined;
} & ControlInteraction<(files: readonly File[]) => void>;

/*
 * Components.
 */

/**
 * A real file input, under a label drawn as a button that names it, so the picker opens from the
 * server's markup and a keyboard and a screen reader use the browser's own. A file picked before the
 * page hydrated waits in the input, unheard, so it is taken once it does.
 */
export function FilePicker({
  accept,
  count,
  isDisabled,
  isUnavailable,
  labelledBy,
  describedBy,
  className,
  variant,
  choose,
  children
}: Pick<FileChoiceProps, 'accept' | 'count'> & {
  isDisabled: boolean;
  isUnavailable?: boolean;
  labelledBy?: string;
  describedBy: string | undefined;
  className?: string;
  variant?: ButtonLook['variant'];
  choose: (files: readonly File[]) => void;
  children: ReactNode;
}) {
  const inputId = useId();
  const input = useFilePickerInput(isDisabled || isUnavailable === true ? 'disabled' : 'enabled', choose);
  return (
    <label
      className={cx(button({element: 'native', variant}), className)}
      htmlFor={inputId}
      data-native-control
      data-disabled={isDisabled || isUnavailable || undefined}
    >
      {children}
      <input
        {...input}
        className={css({
          position: 'absolute',
          inset: 'none',
          width: 'fill',
          height: 'fill',
          opacity: 'nativeInput',
          // The label opens the picker, so the pointer never reaches the input, and no browser shows
          // the input's own "No file selected." tooltip over a button that opens straight into a choice.
          pointerEvents: 'none',
          cursor: 'inherit'
        })}
        id={inputId}
        type="file"
        accept={accept.length > 0 ? accept.join(',') : undefined}
        multiple={count === 'several'}
        disabled={isDisabled}
        aria-disabled={isUnavailable || undefined}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
      />
    </label>
  );
}

/*
 * Hooks.
 */

/** @sideEffect Adopts native file choices and fences picks against changes in availability. */
function useFilePickerInput(availability: ControlAvailability, choose: (files: readonly File[]) => void) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dialog = useDialogFence(availability);
  const adoptEarlyChoice = useEffectEvent(() => {
    if (inputRef.current !== null) {
      takePicked(inputRef.current, choose);
    }
  });
  useEffect(() => {
    adoptEarlyChoice();
  }, []);
  return {
    ref: inputRef,
    onClick: (event: MouseEvent<HTMLInputElement>): void => {
      if (availability === 'disabled') {
        event.preventDefault();
        return;
      }
      dialog.open();
    },
    onChange: (event: ChangeEvent<HTMLInputElement>): void => {
      const input = event.currentTarget;
      if (dialog.checkPickIsCurrent()) {
        takePicked(input, choose);
        return;
      }
      input.value = '';
    }
  };
}

export function useFileChoice({
  accept,
  count,
  onChange,
  checkFiles,
  checkSelection,
  isDisabled
}: Pick<FileChoiceProps, 'accept' | 'count' | 'onChange' | 'checkFiles' | 'checkSelection'> & {
  isDisabled: boolean;
}) {
  const [refused, setRefused] = useState<string | undefined>(undefined);
  const choose = (files: readonly File[]) => {
    if (isDisabled) {
      return;
    }
    const choice = computeChoice(files, accept, count, checkFiles, checkSelection);
    switch (choice.kind) {
      case 'none':
        return;
      case 'refused':
        setRefused(choice.reason);
        return;
      case 'chosen':
        setRefused(undefined);
        onChange?.(choice.files);
    }
  };
  const remove = () => {
    if (isDisabled) {
      return;
    }
    setRefused(undefined);
    onChange?.([]);
  };
  return {refused, choose, remove};
}

/*
 * Helpers.
 */

/**
 * Hands `choose` the files picked in `input`, then clears it, so picking the same file again still
 * counts. A picker closed with nothing picked, or a pick taken before the page hydrated, which then
 * replays its change on an input already cleared, chooses nothing and refuses nothing.
 * @sideEffect Clears `input`.
 */
function takePicked(input: HTMLInputElement, choose: (files: readonly File[]) => void): void {
  const files = [...(input.files ?? [])];
  if (files.length > 0) {
    choose(files);
  }
  input.value = '';
}
