import {useEffect, useEffectEvent, useId, useRef, useState} from 'react';
import type {ChangeEvent, ClipboardEvent, DragEvent, MouseEvent, ReactNode} from 'react';
import {isFileDropItem, useDrop} from 'react-aria-components';
import type {DropItem} from 'react-aria-components';

import {Button} from '#/Button.tsx';
import type {ButtonLook} from '#/Button.tsx';
import {
  computeChoice,
  computeFileKind,
  computeNoun,
  describeAccept,
  describeChosen,
  describeDropLine,
  describeNames
} from '#/fileChoice.ts';
import type {ChosenFile, FileCount, FileKind} from '#/fileChoice.ts';
import {downloadGlyph, fileImageGlyph, fileOtherGlyph, fileTableGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import type {ControlAvailability, ControlInteraction} from '#/types/controls.ts';
import {useAvailabilityFence, useDialogFence} from '#/useAvailabilityFence.ts';
import {css, cx} from '#styled-system/css/index.js';
import {button, fileField} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type FileFieldProps = (
  | {
      readonly presentation?: 'zone';
      /** The id of the words that name the field. */
      labelId: string;
    }
  | {
      /**
       * Its button alone, named `label`, for a page that takes a dropped file itself. Why a file is
       * refused follows it as a line of its own in its row.
       */
      readonly presentation: 'button';
      readonly label: string;
      readonly className?: string;
      readonly variant?: ButtonLook['variant'];
      readonly glyph?: Glyph;
      readonly 'aria-disabled'?: boolean;
      readonly 'aria-describedby'?: string;
    }
) & {
  /** The types it takes, as file extensions such as `.csv` or MIME types such as `image/*`. */
  accept: readonly string[];
  count: FileCount;
  value: readonly ChosenFile[];
  /** Why files of a type it takes are still turned away, such as being too large to read. */
  checkFiles?: (files: readonly File[]) => string | undefined;
  /** Refuses the whole picker, paste or drop batch before type filtering or choosing its first file. */
  checkSelection?: (files: readonly File[]) => string | undefined;
} & ControlInteraction<(files: readonly File[]) => void>;

/*
 * Constants.
 */

/** The icon for what a field holds: an image, a table, or any other document. */
const KIND_GLYPHS: Readonly<Record<FileKind, Glyph>> = {
  image: fileImageGlyph,
  table: fileTableGlyph,
  document: fileOtherGlyph
};

/*
 * Components.
 */

/**
 * A zone to drop a file on, or a button to choose one, and once chosen its name and size, with Replace
 * and Remove. A real file input sits under the button, which is its label, so the picker opens from the
 * server's markup and a keyboard and a screen reader use the browser's own. A file chosen before the
 * page's code loads is taken once it does. A file copied to the clipboard can be pasted while the field
 * has focus.
 */
export function FileField(props: FileFieldProps) {
  if (props.presentation === 'button') {
    return <FileButton {...props} />;
  }
  return <FileZone {...props} />;
}

function FileZone({
  labelId,
  accept,
  count,
  value,
  onChange,
  checkFiles,
  checkSelection,
  isDisabled = false
}: Extract<FileFieldProps, {labelId: string}>) {
  const classes = fileField();
  const hintId = useId();
  const {refused, choose, remove} = useFileChoice({
    accept,
    count,
    onChange,
    checkFiles,
    checkSelection,
    isDisabled
  });
  useRefuseStrayDrops();

  const noun = computeNoun(accept, count);
  const {zoneProps, isDropTarget} = useFileDrop({choose, isDisabled});

  const [first] = value;
  return (
    <div {...zoneProps} className={classes.zone} data-state={first === undefined ? 'empty' : 'chosen'}>
      <FileSummary
        value={value}
        dropLine={describeDropLine(isDropTarget, count, noun)}
        hint={refused ?? describeHeld(accept, value)}
        hintId={hintId}
        isRefused={refused !== undefined}
      />
      <FileActions
        labelId={labelId}
        hintId={hintId}
        accept={accept}
        count={count}
        isDisabled={isDisabled}
        hasFile={first !== undefined}
        noun={noun}
        choose={choose}
        remove={remove}
      />
    </div>
  );
}

function FileButton({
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
}: Extract<FileFieldProps, {presentation: 'button'}>) {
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

function FileActions({
  labelId,
  hintId,
  accept,
  count,
  isDisabled,
  hasFile,
  noun,
  choose,
  remove
}: Pick<FileFieldProps, 'accept' | 'count'> & {
  labelId: string;
  isDisabled: boolean;
  hintId: string;
  hasFile: boolean;
  noun: string;
  choose: (files: readonly File[]) => void;
  remove: () => void;
}) {
  const classes = fileField();
  return (
    <div className={classes.actions}>
      <FilePicker
        accept={accept}
        count={count}
        isDisabled={isDisabled}
        labelledBy={labelId}
        describedBy={hintId}
        className={classes.action}
        choose={choose}
      >
        {hasFile ? 'Replace' : `Choose ${noun}`}
      </FilePicker>
      {hasFile && (
        <Button className={classes.action} isDisabled={isDisabled} onPress={remove}>
          Remove
        </Button>
      )}
    </div>
  );
}

/**
 * A real file input, under a label drawn as a button that names it, so the picker opens from the
 * server's markup and a keyboard and a screen reader use the browser's own. A file picked before the
 * page hydrated waits in the input, unheard, so it is taken once it does.
 */
function FilePicker({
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
}: Pick<FileFieldProps, 'accept' | 'count'> & {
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

function FileSummary({
  value,
  dropLine,
  hint,
  hintId,
  isRefused
}: {
  value: readonly ChosenFile[];
  dropLine: string;
  hint: string;
  hintId: string;
  isRefused: boolean;
}) {
  const classes = fileField();
  const [first] = value;
  return (
    <>
      <Icon
        glyph={first === undefined ? downloadGlyph : KIND_GLYPHS[computeFileKind(first)]}
        size="xl"
        className={classes.icon}
      />
      <div className={classes.lines}>
        {first === undefined ? (
          <span className={classes.dropLine}>{dropLine}</span>
        ) : (
          <span className={classes.name}>{describeNames(value)}</span>
        )}
        <span
          className={classes.hint}
          id={hintId}
          data-tone={isRefused ? 'error' : undefined}
          aria-live="polite"
        >
          {hint}
        </span>
      </div>
    </>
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

function useFileChoice({
  accept,
  count,
  onChange,
  checkFiles,
  checkSelection,
  isDisabled
}: Pick<FileFieldProps, 'accept' | 'count' | 'onChange' | 'checkFiles' | 'checkSelection'> & {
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

/**
 * The zone's handlers for files dropped or pasted on it, which it hands `choose`, and whether a drag of
 * files is over it. A drag of anything else, such as text, is no drop target. A drop's files arrive
 * after it, and are dropped too when the field was disabled in between, even if enabled again since.
 * @sideEffect Hands `choose` the files of each drop and paste.
 */
function useFileDrop({choose, isDisabled}: {choose: (files: readonly File[]) => void; isDisabled: boolean}) {
  const zoneRef = useRef<HTMLDivElement>(null);
  // Whether what's dragged over the zone holds files, which only the browser's own event says.
  const draggedRef = useRef({hasFiles: false});
  const fenceRef = useAvailabilityFence(isDisabled ? 'disabled' : 'enabled');
  const drop = async (items: readonly DropItem[]) => {
    const {generation} = fenceRef.current;
    const files = await Promise.all(items.filter(isFileDropItem).map(item => item.getFile()));
    const now = fenceRef.current;
    if (now.availability === 'enabled' && now.generation === generation) {
      choose(files);
    }
  };
  const {dropProps, isDropTarget} = useDrop({
    ref: zoneRef,
    isDisabled,
    getDropOperation: () => (draggedRef.current.hasFiles ? 'copy' : 'cancel'),
    onDrop: event => void drop(event.items)
  });
  return {
    isDropTarget,
    zoneProps: {
      ...dropProps,
      ref: zoneRef,
      'data-drop-target': isDropTarget || undefined,
      onDragEnterCapture: (event: DragEvent<HTMLDivElement>) => {
        draggedRef.current.hasFiles = event.dataTransfer.types.includes('Files');
      },
      onPaste: (event: ClipboardEvent<HTMLDivElement>) => choose([...event.clipboardData.files])
    }
  };
}

/**
 * Turns away a file dropped anywhere else on the page, which the browser would otherwise open in place
 * of the page.
 * @sideEffect Listens on the window while the field is mounted.
 */
function useRefuseStrayDrops(): void {
  useEffect(() => {
    const refuse = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes('Files') === true && !event.defaultPrevented) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'none';
      }
    };
    window.addEventListener('dragover', refuse);
    window.addEventListener('drop', refuse);
    return () => {
      window.removeEventListener('dragover', refuse);
      window.removeEventListener('drop', refuse);
    };
  }, []);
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

function describeHeld(accept: readonly string[], value: readonly ChosenFile[]): string {
  return value.length === 0 ? describeAccept(accept) : describeChosen(value);
}
