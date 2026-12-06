import {ModifierKey, useKeyboardPlatform} from '@typerionlabs/ui';
import {readModifierKey} from '@typerionlabs/ui/keyboard-platform';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/**
 * The id of the page's one description of how to leave a code editor. Tab indents inside an editor, so
 * a keyboard user needs to hear that Escape then Tab moves on.
 */
export const EDITOR_KEYBOARD_HINT_ID = 'editor-keyboard-hint';
export const EDITOR_EXIT_HINT_ID = 'editor-exit-hint';

export const EDITOR_EXIT_HINT = 'Escape, then Tab leaves the editor.';

/*
 * Components.
 */

/** Describes every editor on focus without taking space or announcing source edits. */
export function EditorKeyboardHint() {
  const platform = useKeyboardPlatform();
  return (
    <p className={hint} id={EDITOR_KEYBOARD_HINT_ID}>
      Tab indents.{' '}
      <span id={EDITOR_EXIT_HINT_ID}>
        {EDITOR_EXIT_HINT} {readModifierKey(platform, 'spoken')} plus Enter runs this cell. Shift plus Enter
        runs code and moves to the next cell.
      </span>
    </p>
  );
}

/**
 * Names the run binding without changing the hint's box when static HTML acquires its platform. A touch
 * screen has no keys to press, so it shows nothing there.
 */
export function RunHint() {
  return (
    <span className={keyboardOnly}>
      Run or <ModifierKey />
      +Enter runs this cell. Shift+Enter runs code and moves to the next cell.
    </span>
  );
}

/*
 * Styles.
 */

const hint = css({srOnly: true});

const keyboardOnly = css({_pointerCoarse: {display: 'none'}});
