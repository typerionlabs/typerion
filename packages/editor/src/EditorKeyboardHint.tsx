import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/**
 * The id of the page's one description of how to leave a code editor. Tab indents inside an editor, so
 * a keyboard user needs to hear that Escape then Tab moves on.
 */
export const EDITOR_KEYBOARD_HINT_ID = 'editor-keyboard-hint';

/*
 * Components.
 */

/** Describes every editor on focus without taking space or announcing source edits. */
export function EditorKeyboardHint() {
  return (
    <p className={hint} id={EDITOR_KEYBOARD_HINT_ID}>
      Tab indents. Press Escape, then Tab, to move to the next control.{' '}
      {readKeyboardPlatform() === 'mac' ? 'Command' : 'Control'} plus Enter runs this cell. Shift plus Enter
      runs code and moves to the next cell.
    </p>
  );
}

/*
 * Styles.
 */

const hint = css({srOnly: true});

/*
 * Helpers.
 */

/** Names only the modifier that the cell editor's `Mod-Enter` binding accepts. */
export function computeRunHint(): string {
  const modifier = readKeyboardPlatform() === 'mac' ? '⌘' : 'Ctrl';
  return `Run or ${modifier}+Enter runs this cell. Shift+Enter runs code and moves to the next cell.`;
}
