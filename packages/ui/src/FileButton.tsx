import {useId} from 'react';

import type {ButtonLook} from '#/Button.tsx';
import {FilePicker, useFileChoice} from '#/FilePicker.tsx';
import type {FileChoiceProps} from '#/FilePicker.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {fileField} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type FileButtonProps = FileChoiceProps & {
  readonly label: string;
  readonly className?: string;
  readonly variant?: ButtonLook['variant'];
  readonly glyph?: Glyph;
  readonly 'aria-disabled'?: boolean;
  readonly 'aria-describedby'?: string;
};

/*
 * Components.
 */

/** A native file picker button with a description of any refused choice. */
export function FileButton({
  label,
  className,
  variant,
  glyph,
  'aria-disabled': isUnavailable,
  'aria-describedby': describedBy,
  accept,
  count,
  onChange,
  checkFiles,
  checkSelection,
  isDisabled = false
}: FileButtonProps) {
  const classes = fileField();
  const refusalId = useId();
  const {refused, choose} = useFileChoice({accept, count, onChange, checkFiles, checkSelection, isDisabled});
  return (
    <>
      <FilePicker
        accept={accept}
        count={count}
        isDisabled={isDisabled}
        describedBy={refused === undefined ? describedBy : refusalId}
        choose={choose}
        className={className}
        variant={variant}
        isUnavailable={isUnavailable}
      >
        {glyph !== undefined && <Icon glyph={glyph} size="label" />}
        {label}
      </FilePicker>
      {refused !== undefined && (
        <span className={classes.refusal} id={refusalId} role="alert">
          {refused}
        </span>
      )}
    </>
  );
}
