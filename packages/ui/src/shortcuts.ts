/*
 * A shortcut, given as a TanStack Hotkeys chord such as `Mod+Shift+Enter`, written out for people and
 * for assistive technology.
 */

import {formatForDisplay, formatHotkey, parseHotkey} from '@tanstack/react-hotkeys';
import type {FormatDisplayOptions, HotkeyChord} from '@tanstack/react-hotkeys';

import {readKeyboardPlatform} from '#/keyboardPlatform.ts';

/*
 * Constants.
 */

/**
 * How each computer writes a shortcut: a Mac's run together, as its menus write ⇧⌘↵, and everyone
 * else's joined by `+`, with Enter spelled out, as in Ctrl+Shift+Enter.
 */
const DISPLAY_OPTIONS = {
  mac: {separatorToken: ''},
  other: {keyLabels: {Enter: 'Enter'}}
} as const satisfies Readonly<Record<string, FormatDisplayOptions>>;

/*
 * Helpers.
 */

/**
 * `hotkey` as `aria-keyshortcuts` writes it, for a Mac and for every other computer, such as
 * `Meta+B Control+B`. The server knows neither, so it names both.
 */
export function computeAriaShortcuts(hotkey: HotkeyChord | undefined): string | undefined {
  if (hotkey === undefined) {
    return undefined;
  }
  const forms = (['mac', 'windows'] as const).map(platform => formatHotkey(parseHotkey(hotkey, platform)));
  return [...new Set(forms)].join(' ');
}

/** `hotkey` as this computer writes it, such as ⌘B on a Mac and Ctrl+B elsewhere. */
export function computeShortcutText(hotkey: HotkeyChord): string {
  const platform = readKeyboardPlatform();
  const options = platform === 'mac' ? DISPLAY_OPTIONS.mac : DISPLAY_OPTIONS.other;
  return formatForDisplay(hotkey, {...options, platform});
}
