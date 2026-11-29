import type {HotkeyChord} from '@tanstack/react-hotkeys';

import {computeShortcutText} from '#/shortcuts.ts';
import {css, cx} from '#styled-system/css/index.js';

/** Platform-formatted key content, including its spoken text. */
export function KeyboardShortcut({shortcut, className}: {shortcut: HotkeyChord; className?: string}) {
  return <span className={cx(css({whiteSpace: 'nowrap'}), className)}>{computeShortcutText(shortcut)}</span>;
}
