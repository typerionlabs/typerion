import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/**
 * The id of the page's one description of how to leave a code editor. Tab indents inside an editor, so
 * a keyboard user needs to hear that Escape then Tab moves on.
 */
export const EDITOR_KEYBOARD_HINT_ID = 'editor-keyboard-hint';

const EDITOR_KEYBOARD_HINT =
  'Tab indents. Press Escape, then Tab, to move to the next control. Command or Control plus Enter runs this cell. Shift plus Enter runs code and moves to the next cell.';

/*
 * Components.
 */

/** Describes every editor once, with a quiet reminder beside the editor that has keyboard focus. */
export function EditorKeyboardHint({placement = 'description'}: {placement?: 'description' | 'inline'}) {
  if (placement === 'inline') {
    return (
      <p className={inlineHint} aria-hidden="true">
        Escape, then Tab to leave the editor.
      </p>
    );
  }
  return (
    <p className={hint} id={EDITOR_KEYBOARD_HINT_ID}>
      {EDITOR_KEYBOARD_HINT}
    </p>
  );
}

/*
 * Styles.
 */

const hint = css({srOnly: true});

const inlineHint = css({
  margin: 'none',
  paddingInline: 'code',
  paddingBlock: 'control.gap',
  color: 'text.muted',
  fontFamily: 'body',
  fontSize: 'hint',
  visibility: 'hidden',
  '[data-cell-editor]:has(.cm-content:focus-visible, [data-editor-stand-in]:focus-visible) > &': {
    visibility: 'visible'
  }
});
