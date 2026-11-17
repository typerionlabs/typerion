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
  'Tab indents. Press Escape, then Tab, to move to the next control. Command or Control plus Enter runs the cell.';

/*
 * Components.
 */

/** Every editor on the page is described by this one hidden line. */
export function EditorKeyboardHint() {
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
