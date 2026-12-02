import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {expect, test} from 'vitest';

import {computeAriaShortcuts} from '#/shortcuts.ts';

/*
 * Tests.
 */

test.each([
  {shortcut: undefined, mac: undefined, other: undefined},
  {shortcut: 'Mod+B', mac: 'Meta+B', other: 'Control+B'},
  {shortcut: 'Mod+Shift+Enter', mac: 'Shift+Meta+Enter', other: 'Control+Shift+Enter'},
  {shortcut: 'Alt+Shift+ArrowDown', mac: 'Alt+Shift+ArrowDown', other: 'Alt+Shift+ArrowDown'},
  {shortcut: 'Control+Alt+Shift+Meta+K', mac: 'Control+Alt+Shift+Meta+K', other: 'Control+Alt+Shift+Meta+K'},
  {shortcut: 'Escape', mac: 'Escape', other: 'Escape'},
  {shortcut: 'Mod+[KeyQ]', mac: 'Meta+[KeyQ]', other: 'Control+[KeyQ]'}
] satisfies readonly {
  shortcut: HotkeyChord | undefined;
  mac: string | undefined;
  other: string | undefined;
}[])('names only the accepted platform binding for $shortcut', ({shortcut, mac, other}) => {
  expect(computeAriaShortcuts(shortcut, 'mac')).toBe(mac);
  expect(computeAriaShortcuts(shortcut, 'windows')).toBe(other);
  expect(computeAriaShortcuts(shortcut, 'linux')).toBe(other);
});
