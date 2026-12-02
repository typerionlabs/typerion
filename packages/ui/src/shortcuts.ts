/*
 * A shortcut, given as a TanStack Hotkeys chord such as `Mod+Shift+Enter`, written out for people and
 * for assistive technology.
 */

import {parseHotkey} from '@tanstack/react-hotkeys';
import type {HotkeyChord} from '@tanstack/react-hotkeys';

import type {KeyboardPlatform} from '#/keyboardPlatform.ts';

/** The binding accepted on this platform, in `aria-keyshortcuts` notation. */
export function computeAriaShortcuts(
  hotkey: HotkeyChord | undefined,
  platform: KeyboardPlatform
): string | undefined {
  if (hotkey === undefined) {
    return undefined;
  }
  const parsed = parseHotkey(hotkey, platform);
  const key = parsed.code === undefined ? parsed.key : `[${parsed.code}]`;
  return [...parsed.modifiers, key].join('+');
}
