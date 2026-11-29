import {formatForDisplay} from '@tanstack/react-hotkeys';
import type {FormatDisplayOptions, HotkeyChord} from '@tanstack/react-hotkeys';

import {readKeyboardPlatform} from '#/keyboardPlatform.ts';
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
  return <span className={cx(css({whiteSpace: 'nowrap'}), className)}>{computeShortcutText(shortcut)}</span>;
}

/*
 * Helpers.
 */

/** `hotkey` as this computer writes it, such as ⌘B on a Mac and Ctrl+B elsewhere. */
function computeShortcutText(hotkey: HotkeyChord): string {
  const platform = readKeyboardPlatform();
  const options = platform === 'mac' ? DISPLAY_OPTIONS.mac : DISPLAY_OPTIONS.other;
  return formatForDisplay(hotkey, {...options, platform});
}
