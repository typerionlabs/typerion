import type {ReactNode} from 'react';
import {FileTrigger as AriaFileTrigger} from 'react-aria-components';

import type {FileCount} from '#/fileChoice.ts';

/*
 * Types.
 */

export type FileTriggerProps = {
  /** The types it offers, as file extensions such as `.md` or MIME types such as `text/markdown`. */
  accept: readonly string[];
  count: FileCount;
  /** Hears the files picked. A picker closed with nothing picked says nothing. */
  onSelect: (files: readonly File[]) => void;
  /** The `Button` that opens the picker. */
  children: ReactNode;
};

/*
 * Components.
 */

/**
 * Opens the device's file picker from its button's press, such as an Open button's. It needs the
 * page's code, so a field that must work before then is a `FileField`.
 */
export function FileTrigger({accept, count, onSelect, children}: FileTriggerProps) {
  return (
    <AriaFileTrigger
      acceptedFileTypes={accept}
      allowsMultiple={count === 'several'}
      onSelect={files => {
        if (files !== null && files.length > 0) {
          onSelect([...files]);
        }
      }}
    >
      {children}
    </AriaFileTrigger>
  );
}
