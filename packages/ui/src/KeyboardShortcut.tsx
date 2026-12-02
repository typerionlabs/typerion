import {formatForDisplay} from '@tanstack/react-hotkeys';
import type {FormatDisplayOptions, HotkeyChord} from '@tanstack/react-hotkeys';

import type {KeyboardPlatform} from '#/keyboardPlatform.ts';
import {useKeyboardPlatform} from '#/KeyboardPlatformProvider.tsx';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** Mac menus run symbols together. Other platforms spell out Enter and join keys with `+`. */
const DISPLAY_OPTIONS = {
  mac: {separatorToken: ''},
  other: {keyLabels: {Enter: 'Enter'}}
} as const satisfies Readonly<Record<string, FormatDisplayOptions>>;

/*
 * Components.
 */

/** Platform-formatted key content, including its spoken text. */
export function KeyboardShortcut({shortcut, className}: {shortcut: HotkeyChord; className?: string}) {
  const platform = useKeyboardPlatform();
  return (
    <span className={cx(css({whiteSpace: 'nowrap'}), className)}>
      {computeShortcutText(shortcut, platform)}
    </span>
  );
}

/*
 * Helpers.
 */

/** `hotkey` as this computer writes it, such as ⌘B on a Mac and Ctrl+B elsewhere. */
function computeShortcutText(hotkey: HotkeyChord, platform: KeyboardPlatform): string {
  const options = platform === 'mac' ? DISPLAY_OPTIONS.mac : DISPLAY_OPTIONS.other;
  return formatForDisplay(hotkey, {...options, platform});
}
