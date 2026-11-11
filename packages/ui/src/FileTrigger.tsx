import {useContext} from 'react';
import type {ContextType, MouseEvent, ReactNode, Ref} from 'react';
import {FileTrigger as AriaFileTrigger, ButtonContext, Input} from 'react-aria-components';

import type {FileCount} from '#/fileChoice.ts';
import type {ControlInteraction} from '#/types/controls.ts';
import {useDialogFence} from '#/useAvailabilityFence.ts';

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
 * Disabled, it opens no dialog, disables a React Aria button child, and takes no pick from a dialog
 * opened before.
 */
export function FileTrigger({
  accept,
  count,
  onSelect,
  children,
  inputRef,
  isDisabled = false
}: FileTriggerProps) {
  const dialog = useDialogFence(isDisabled ? 'disabled' : 'enabled');
  const hasChild = children !== undefined && children !== null && typeof children !== 'boolean';
  if (!hasChild && inputRef === undefined) {
    throw new Error('FileTrigger needs a pressable child or a native input ref.');
  }
  const choose = (files: FileList | null) => {
    if (dialog.checkPickIsCurrent() && files !== null && files.length > 0) {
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
          dialog.open();
        }}
        onChange={event => choose(event.currentTarget.files)}
      />
    );
  }
  // React Aria's trigger has no disabled state and keeps its input enabled, so a click on the input is
  // refused here, whatever the child is.
  return (
    <AriaFileTrigger
      ref={inputRef}
      acceptedFileTypes={accept}
      allowsMultiple={count === 'several'}
      onSelect={choose}
      onClickCapture={(event: MouseEvent<HTMLInputElement>) => {
        if (isDisabled) {
          event.preventDefault();
          return;
        }
        dialog.open();
      }}
    >
      <DisabledButtons isDisabled={isDisabled}>{children}</DisabledButtons>
    </AriaFileTrigger>
  );
}

/** Disables the React Aria buttons inside, in every slot the surrounding context names. */
function DisabledButtons({isDisabled, children}: {isDisabled: boolean; children: ReactNode}) {
  const outer = useContext(ButtonContext);
  return (
    <ButtonContext.Provider value={isDisabled ? computeDisabledButtons(outer) : outer}>
      {children}
    </ButtonContext.Provider>
  );
}

/*
 * Helpers.
 */

/** The button context with `isDisabled` added, to each named slot when it has them. */
function computeDisabledButtons(outer: ContextType<typeof ButtonContext>): ContextType<typeof ButtonContext> {
  if (outer !== null && outer !== undefined && 'slots' in outer && outer.slots !== undefined) {
    const slots = outer.slots as Record<string | symbol, object>;
    return {
      ...outer,
      slots: Object.fromEntries(
        Reflect.ownKeys(slots).map(slot => [slot, {...slots[slot], isDisabled: true}])
      )
    } as ContextType<typeof ButtonContext>;
  }
  return {...outer, isDisabled: true};
}
