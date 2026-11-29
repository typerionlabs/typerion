import type {HotkeyChord} from '@tanstack/react-hotkeys';

/*
 * Types.
 */

export type Shortcut = {
  readonly label: string;
  readonly group: 'Running cells' | 'Editing' | 'Moving around code' | 'The app';
  readonly keys: readonly HotkeyChord[];
};

/*
 * Constants.
 */

/** Registrations and their reader-facing hints share these descriptions. */
export const SHORTCUTS = {
  run: {label: 'Run cell', group: 'Running cells', keys: ['Mod+Enter']},
  advance: {label: 'Run code and move to the next cell', group: 'Running cells', keys: ['Shift+Enter']},
  runAll: {label: 'Run all', group: 'Running cells', keys: ['Mod+Shift+Enter']},
  definition: {label: 'Go to definition', group: 'Moving around code', keys: ['F12']},
  references: {label: 'Find references', group: 'Moving around code', keys: ['Shift+F12']},
  rename: {label: 'Rename…', group: 'Editing', keys: ['F2']},
  mode: {label: 'Edit / Preview', group: 'The app', keys: ['Mod+E']},
  sidebar: {label: 'Show / hide sidebar', group: 'The app', keys: ['Mod+B']},
  shortcuts: {label: 'Keyboard shortcuts', group: 'The app', keys: ['?']}
} as const satisfies Record<string, Shortcut>;

/** Built-in editor gestures combine commands rather than registering a chord. */
export const EDITOR_SEQUENCES = {
  leave: {label: 'Leave a cell editor', group: 'Editing', keys: ['Escape', 'Tab']}
} as const satisfies Record<string, Shortcut>;

/** These editor gestures have no reader-facing action name yet. */
export const UNNAMED_EDITOR_KEYS = {
  hover: 'Mod-k Mod-i',
  signature: 'Mod-Shift-Space'
} as const;

/*
 * Helpers.
 */

/** Converts registration syntax, leaving display formatting to `KeyboardShortcut`. */
export function computeEditorKey(shortcut: Shortcut): string {
  return shortcut.keys.map(key => key.replaceAll('+', '-')).join(' ');
}
