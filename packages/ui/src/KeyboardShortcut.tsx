import type {HotkeyChord} from '@tanstack/react-hotkeys';

import {computeShortcutText} from '#/shortcuts.ts';
import {css, cx} from '#styled-system/css/index.js';

/** A visual shortcut hint, separate from the action's accessible name. */
export function KeyboardShortcut({shortcut, className}: {shortcut: HotkeyChord; className?: string}) {
  return (
    <span aria-hidden="true" className={cx(css({whiteSpace: 'nowrap'}), className)}>
      {computeShortcutText(shortcut)}
    </span>
  );
}
