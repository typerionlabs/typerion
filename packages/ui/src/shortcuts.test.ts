import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {expect, test} from 'vitest';

import {computeAriaShortcuts} from '#/shortcuts.ts';

/*
 * Tests.
 */

test.each<{shortcut: HotkeyChord | undefined; expected: string | undefined}>([
  {shortcut: undefined, expected: undefined},
  {shortcut: 'Mod+B', expected: 'Meta+B Control+B'},
  {shortcut: 'Mod+Shift+Enter', expected: 'Shift+Meta+Enter Control+Shift+Enter'},
  {shortcut: 'Alt+Shift+ArrowDown', expected: 'Alt+Shift+ArrowDown'},
  {shortcut: 'Control+Alt+Shift+Meta+K', expected: 'Control+Alt+Shift+Meta+K'},
  {shortcut: 'Escape', expected: 'Escape'},
  {shortcut: 'Mod+[KeyQ]', expected: 'Meta+[KeyQ] Control+[KeyQ]'}
])('names $shortcut for both keyboard platforms without duplicate chords', ({shortcut, expected}) => {
  expect(computeAriaShortcuts(shortcut)).toBe(expected);
});
