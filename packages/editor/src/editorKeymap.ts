import {defaultKeymap, historyKeymap, indentWithTab, redo, toggleComment, undo} from '@codemirror/commands';
import type {KeyBinding} from '@codemirror/view';
import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';

import type {Shortcut} from '#/shortcuts.ts';

/*
 * Constants.
 */

export const STANDARD_EDITOR_KEYMAP: readonly KeyBinding[] = [
  ...defaultKeymap,
  ...historyKeymap,
  indentWithTab
];

const LISTED_COMMANDS = [
  {run: undo, label: 'Undo'},
  {run: redo, label: 'Redo'},
  {run: toggleComment, label: 'Comment a line'}
] as const;

/*
 * Helpers.
 */

/** Reads the installed defaults rather than copying their platform-dependent keys. */
export function listStandardShortcuts(): readonly Shortcut[] {
  const platform = readKeyboardPlatform();
  return LISTED_COMMANDS.flatMap(command => {
    const binding = STANDARD_EDITOR_KEYMAP.find(candidate => candidate.run === command.run);
    if (binding === undefined) {
      throw new Error(`The editor no longer registers ${command.label}.`);
    }
    const platformKey = platform === 'mac' ? binding.mac : binding.key;
    const key = platformKey ?? binding.key;
    if (key === undefined) {
      return [];
    }
    return [{label: command.label, group: 'Editing', keys: [key.replaceAll('-', '+') as HotkeyChord]}];
  });
}
