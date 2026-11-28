import {parseHotkey} from '@tanstack/hotkeys';
import type {ParsedHotkeyChord} from '@tanstack/hotkeys';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';

import {FRAME_SHORTCUTS} from '#/frameShortcuts.ts';
import type {FrameShortcut} from '#/frameShortcuts.ts';

/** Resolve the platform once, with the same parser the app's keyboard handlers use. */
export const FRAME_CHORDS: readonly {
  readonly shortcut: FrameShortcut;
  readonly chord: ParsedHotkeyChord;
}[] = FRAME_SHORTCUTS.map(shortcut => ({shortcut, chord: parseHotkey(shortcut, readKeyboardPlatform())}));
