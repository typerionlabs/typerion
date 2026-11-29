import type {Ref} from 'react';
import {Input} from 'react-aria-components';

import type {FileCount} from '#/fileChoice.ts';
import type {ControlInteraction} from '#/types/controls.ts';
import {useDialogFence} from '#/useAvailabilityFence.ts';

/*
 * Types.
 */

/** `onSelect` hears the files picked. A picker closed with nothing picked says nothing. */
export type HiddenFileInputProps = {
  /** The types it offers, as file extensions such as `.md` or MIME types such as `text/markdown`. */
  accept: readonly string[];
  count: FileCount;
  inputRef: NonNullable<Ref<HTMLInputElement>>;
} & ControlInteraction<(files: readonly File[]) => void, 'onSelect'>;

/*
 * Components.
 */

/** A composite opens the native ref within its user gesture. Disabling fences earlier dialogs. */
export function HiddenFileInput({
  accept,
  count,
  onSelect,
  inputRef,
  isDisabled = false
}: HiddenFileInputProps) {
  const dialog = useDialogFence(isDisabled ? 'disabled' : 'enabled');
  const choose = (files: FileList | null) => {
    if (dialog.checkPickIsCurrent() && files !== null && files.length > 0) {
      onSelect?.([...files]);
    }
  };
  return (
    <Input
      type="file"
      ref={inputRef}
      hidden
      disabled={isDisabled}
      accept={accept.join(',')}
      multiple={count === 'several'}
      onClick={event => {
        event.stopPropagation();
        event.currentTarget.value = '';
        dialog.open();
      }}
      onChange={event => choose(event.currentTarget.files)}
    />
  );
}
