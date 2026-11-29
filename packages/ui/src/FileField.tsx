import {useEffect, useId, useRef} from 'react';
import type {ClipboardEvent, DragEvent} from 'react';
import {isFileDropItem, useDrop} from 'react-aria-components';
import type {DropItem} from 'react-aria-components';

import {Button} from '#/Button.tsx';
import {
  computeFileKind,
  computeNoun,
  describeAccept,
  describeChosen,
  describeDropLine,
  describeNames
} from '#/fileChoice.ts';
import type {ChosenFile, FileKind} from '#/fileChoice.ts';
import {FilePicker, useFileChoice} from '#/FilePicker.tsx';
import type {FileChoiceProps} from '#/FilePicker.tsx';
import {downloadGlyph, fileImageGlyph, fileOtherGlyph, fileTableGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {useAvailabilityFence} from '#/useAvailabilityFence.ts';
import {fileField} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type FileFieldProps = FileChoiceProps & {
  /** The id of the words that name the field. */
  labelId: string;
  value: readonly ChosenFile[];
};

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

/** A drop zone with a native picker, the chosen files, and Replace and Remove actions. */
export function FileField({
  labelId,
  accept,
  count,
  value,
  onChange,
  checkFiles,
  checkSelection,
  isDisabled = false
}: FileFieldProps) {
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

function describeHeld(accept: readonly string[], value: readonly ChosenFile[]): string {
  return value.length === 0 ? describeAccept(accept) : describeChosen(value);
}
