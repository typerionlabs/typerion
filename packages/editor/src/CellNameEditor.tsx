import {useIsHydrated} from '@typerionlabs/ui';
import {useId, useRef, useState} from 'react';

import {normalizeCellNameInput} from '#/cellNames.ts';
import {css} from '#styled-system/css/index.js';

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
  readonly onRename: (name: string) => string | undefined;
}) {
  const isHydrated = useIsHydrated();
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
        <button
          ref={button}
          className={nameButton}
          type="button"
          disabled={!isHydrated}
          aria-describedby={hintId}
          onClick={() => onEditingChange('open')}
        >
          {name}
        </button>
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
  onRename: (name: string) => string | undefined;
  onClose: (focus: 'heading' | 'leave') => void;
  hintId: string;
}) {
  const errorId = useId();
  const [draft, setDraft] = useState(name);
  const [keepError, setKeepError] = useState<string | undefined>(undefined);
  const isClosed = useRef(false);
  const error = (draft.length > 0 ? validate(draft) : undefined) ?? keepError;
  const keep = (focus: 'heading' | 'leave'): void => {
    const refusal = onRename(draft);
    setKeepError(refusal);
    if (refusal === undefined || focus === 'leave') {
      isClosed.current = true;
      onClose(focus);
    }
  };
  return (
    <span className={field}>
      <input
        className={input}
        ref={element => element?.focus()}
        value={draft}
        size={Math.max(draft.length, 4)}
        spellCheck={false}
        autoCapitalize="none"
        autoComplete="off"
        aria-label="Cell name"
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? hintId : `${hintId} ${errorId}`}
        onChange={event => {
          setDraft(normalizeCellNameInput(event.target.value));
          setKeepError(undefined);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            keep('heading');
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            isClosed.current = true;
            onClose('heading');
          }
        }}
        onBlur={() => {
          if (!isClosed.current) {
            keep('leave');
          }
        }}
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
  minWidth: 'none',
  maxWidth: 'fill',
  overflow: 'hidden',
  padding: 'none',
  fontFamily: 'code',
  fontSize: 'code',
  fontWeight: 'name',
  color: 'text',
  textAlign: 'start',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  backgroundColor: 'transparent',
  borderWidth: 'none',
  cursor: 'text',
  _pointerCoarse: {minHeight: 'touchTarget'},
  _focusVisible: {outlineWidth: 'focusRing', outlineStyle: 'solid', outlineColor: 'focusRing'}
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
