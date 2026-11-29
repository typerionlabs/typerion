import type {HotkeyChord} from '@tanstack/react-hotkeys';

import {KeyboardShortcut} from '#/KeyboardShortcut.tsx';

/** A visual duplicate of an action's `aria-keyshortcuts`, hidden from speech. */
export function ShortcutHint({shortcut, className}: {shortcut: HotkeyChord; className?: string}) {
  return (
    <span aria-hidden="true" className={className}>
      <KeyboardShortcut shortcut={shortcut} />
    </span>
  );
}
