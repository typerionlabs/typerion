import type {HotkeyChord} from '@tanstack/react-hotkeys';

import {computeShortcutText} from '#/shortcuts.ts';
import {css, cx} from '#styled-system/css/index.js';

/** A platform-formatted key, hidden from speech when it only repeats an action's hint. */
export function KeyboardShortcut({
  shortcut,
  className,
  exposure = 'hint'
}: {
  shortcut: HotkeyChord;
  className?: string;
  exposure?: 'hint' | 'content';
}) {
  return (
    <span
      aria-hidden={exposure === 'hint' ? true : undefined}
      className={cx(css({whiteSpace: 'nowrap'}), className)}
    >
      {computeShortcutText(shortcut)}
    </span>
  );
}
