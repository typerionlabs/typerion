import {EarlyButton} from '@typerionlabs/ui';
import {useEffect, useId, useRef, useState} from 'react';
import type {KeyboardEvent} from 'react';

import {normalizeCellNameInput} from '#/cellNames.ts';
import {useDraftText} from '#/lib/draftText.ts';
import type {DraftCommit, DraftKey} from '#/lib/draftText.ts';
import {HEADER_WORD} from '#/lib/headerText.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type NameKey = 'enter' | 'escape';

/*
 * Constants.
 */

/** Finds a cell heading's name button, where focus can rest on a cell without being in its source. */
export const CELL_NAME_BUTTON_SELECTOR = '[data-cell-name-button]';

/*
 * Components.
 */

/**
 * The cell's import name. A press turns it into a field: Enter or leaving the field keeps the name, and
 * Escape puts back the old one. Typing keeps to the characters a name can hold, so only a leading digit
 * or a taken name can still be wrong, which shows live under the field, so the header doesn't move.
 */
export function CellNameEditor({
  name,
  isEditing,
  onEditingChange,
  validate,
  onRename
}: {
  readonly name: string;
  readonly isEditing: boolean;
  readonly onEditingChange: (editing: 'open' | 'closed') => void;
  readonly validate: (name: string) => string | undefined;
  readonly onRename: (name: string, signal: AbortSignal) => string | undefined | Promise<string | undefined>;
}) {
  const hintId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const close = (focus: 'heading' | 'leave'): void => {
    onEditingChange('closed');
    if (focus === 'heading') {
      requestAnimationFrame(() => button.current?.focus());
    }
  };
  return (
    <>
      {isEditing ? (
        <NameField name={name} validate={validate} onRename={onRename} onClose={close} hintId={hintId} />
      ) : (
        <EarlyButton
          ref={button}
          data-cell-name-button=""
          className={nameButton}
          type="button"
          aria-describedby={hintId}
          onClick={() => onEditingChange('open')}
        >
          <span className={nameWord}>{name}</span>
        </EarlyButton>
      )}
      <span id={hintId} hidden>
        Rename this cell. Enter to keep the name. Escape to cancel.
      </span>
    </>
  );
}

function NameField({
  name,
  validate,
  onRename,
  onClose,
  hintId
}: {
  name: string;
  validate: (name: string) => string | undefined;
  onRename: (name: string, signal: AbortSignal) => string | undefined | Promise<string | undefined>;
  onClose: (focus: 'heading' | 'leave') => void;
  hintId: string;
}) {
  const errorId = useId();
  const [keepError, setKeepError] = useState<string | undefined>(undefined);
  const pendingRename = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => pendingRename.current?.abort(), []);
  const keep = async (kept: string, focus: 'heading' | 'leave'): Promise<DraftCommit> => {
    const pending = new AbortController();
    pendingRename.current = pending;
    const refusal = await onRename(kept, pending.signal);
    if (pending.signal.aborted) {
      return 'open';
    }
    pendingRename.current = undefined;
    setKeepError(refusal);
    if (refusal === undefined || focus === 'leave') {
      onClose(focus);
      return 'closed';
    }
    return 'open';
  };
  const {draft, fieldProps} = useDraftText({
    initial: name,
    change: typed => {
      pendingRename.current?.abort();
      setKeepError(undefined);
      return normalizeCellNameInput(typed);
    },
    readKey: readNameKey,
    commit: (kept, via) => keep(kept, via === 'blur' ? 'leave' : 'heading'),
    cancel: () => {
      pendingRename.current?.abort();
      onClose('heading');
    }
  });
  const error = (draft.length > 0 ? validate(draft) : undefined) ?? keepError;
  return (
    <span className={field}>
      <input
        {...fieldProps}
        className={input}
        ref={element => element?.focus()}
        size={Math.max(draft.length, 4)}
        spellCheck={false}
        autoCapitalize="none"
        autoComplete="off"
        aria-label="Cell name"
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? hintId : `${hintId} ${errorId}`}
      />
      {error !== undefined && (
        <span className={errorNote} id={errorId} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

/*
 * Styles.
 */

const nameButton = css({
  display: 'inline-flex',
  alignItems: 'center',
  minWidth: 'none',
  maxWidth: 'fill',
  overflow: 'hidden',
  padding: 'none',
  fontFamily: 'code',
  fontSize: 'code',
  fontWeight: 'name',
  color: 'text',
  textAlign: 'start',
  backgroundColor: 'transparent',
  borderWidth: 'none',
  cursor: 'text',
  _pointerCoarse: {minHeight: 'touchTarget'},
  _focusVisible: {outlineWidth: 'focusRing', outlineStyle: 'solid', outlineColor: 'focusRing'}
});

const nameWord = css({
  ...HEADER_WORD,
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
});

const field = css({position: 'relative', display: 'inline-flex', minWidth: 'none'});

const input = css({
  minWidth: 'none',
  maxWidth: 'fill',
  paddingInline: 'nameField.inline',
  fontFamily: 'code',
  fontSize: 'code',
  color: 'text',
  backgroundColor: 'code.bg',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'tipButton',
  _pointerCoarse: {fontSize: 'field', minHeight: 'touchTarget'},
  _focusVisible: {outlineWidth: 'focusRing', outlineStyle: 'solid', outlineColor: 'focusRing'}
});

/** Under the field, over what follows, so the header keeps its height. */
const errorNote = css({
  position: 'absolute',
  insetBlockStart: 'below',
  insetInlineStart: 'none',
  zIndex: 'popup',
  width: 'renameRefusal',
  marginBlockStart: 'tip.gap',
  paddingBlock: 'tip.block',
  paddingInline: 'tip.inline',
  fontFamily: 'body',
  fontSize: 'log',
  fontWeight: 'name',
  color: 'danger',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'tipButton'
});

/*
 * Helpers.
 */

/** Enter keeps the name, unless an IME is still composing it, and Escape puts back the old one. */
function readNameKey(event: KeyboardEvent<HTMLInputElement>): DraftKey<NameKey> | undefined {
  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
    return {end: 'commit', via: 'enter'};
  }
  if (event.key === 'Escape') {
    return {end: 'cancel', via: 'escape'};
  }
  return undefined;
}
