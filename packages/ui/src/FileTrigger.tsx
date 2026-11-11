import {useContext} from 'react';
import type {ReactNode, Ref} from 'react';
import {FileTrigger as AriaFileTrigger, ButtonContext, Input, useSlottedContext} from 'react-aria-components';

import type {FileCount} from '#/fileChoice.ts';
import type {ControlInteraction} from '#/types/controls.ts';

/*
 * Types.
 */

/** `onSelect` hears the files picked. A picker closed with nothing picked says nothing. */
export type FileTriggerProps = {
  /** The types it offers, as file extensions such as `.md` or MIME types such as `text/markdown`. */
  accept: readonly string[];
  count: FileCount;
} & ControlInteraction<(files: readonly File[]) => void, 'onSelect'> &
  (
    | {children: ReactNode; inputRef?: NonNullable<Ref<HTMLInputElement>>}
    | {children?: never; inputRef: NonNullable<Ref<HTMLInputElement>>}
  );

/*
 * Components.
 */

/**
 * A pressable child or composite menu can open this picker. The native input ref lets a menu retain
 * the actual user gesture. A field that must work before the page's code loads is a `FileField`.
 * Disabled, it disables its native input, or a React Aria button child, which then opens nothing.
 */
export function FileTrigger({
  accept,
  count,
  onSelect,
  children,
  inputRef,
  isDisabled = false
}: FileTriggerProps) {
  const outerButton = useContext(ButtonContext);
  const outerButtonProps = useSlottedContext(ButtonContext);
  const hasChild = children !== undefined && children !== null && typeof children !== 'boolean';
  if (!hasChild && inputRef === undefined) {
    throw new Error('FileTrigger needs a pressable child or a native input ref.');
  }
  const choose = (files: FileList | null) => {
    if (!isDisabled && files !== null && files.length > 0) {
      onSelect?.([...files]);
    }
  };
  if (!hasChild) {
    // A childless RAC FileTrigger installs an unused PressResponder. A composite needs only its real input.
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
        }}
        onChange={event => choose(event.currentTarget.files)}
      />
    );
  }
  // React Aria's trigger takes no disabled state of its own, so its button child carries it.
  return (
    <AriaFileTrigger
      ref={inputRef}
      acceptedFileTypes={accept}
      allowsMultiple={count === 'several'}
      onSelect={choose}
    >
      <ButtonContext.Provider value={isDisabled ? {...outerButtonProps, isDisabled} : outerButton}>
        {children}
      </ButtonContext.Provider>
    </AriaFileTrigger>
  );
}
