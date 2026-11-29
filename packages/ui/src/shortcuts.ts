/*
 * A shortcut, given as a TanStack Hotkeys chord such as `Mod+Shift+Enter`, written out for people and
 * for assistive technology.
 */

import {parseHotkey} from '@tanstack/react-hotkeys';
import type {HotkeyChord} from '@tanstack/react-hotkeys';

/**
 * `hotkey` as `aria-keyshortcuts` writes it, for a Mac and for every other computer, such as
 * `Meta+B Control+B`. The server knows neither, so it names both.
 */
export function computeAriaShortcuts(hotkey: HotkeyChord | undefined): string | undefined {
  if (hotkey === undefined) {
    return undefined;
  }
  const forms = (['mac', 'windows'] as const).map(platform => {
    const parsed = parseHotkey(hotkey, platform);
    const key = parsed.code === undefined ? parsed.key : `[${parsed.code}]`;
    return [...parsed.modifiers, key].join('+');
  });
  return [...new Set(forms)].join(' ');
}
