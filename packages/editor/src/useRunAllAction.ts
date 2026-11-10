import {useHotkey} from '@tanstack/react-hotkeys';
import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {playGlyph, useIsHydrated} from '@typerionlabs/ui';

import type {PageAction} from '#/types/chrome.ts';

/*
 * Constants.
 */

/** Runs every cell of the notebook being edited, from anywhere on the page, as the ▶ does. */
const RUN_ALL_HOTKEY = 'Mod+Shift+Enter' satisfies HotkeyChord;

/** Runs every cell by its bar action or key, unless a dialog covers the page. */
export function useRunAllAction(onRunAll: () => void): PageAction {
  const isHydrated = useIsHydrated();
  useHotkey(
    RUN_ALL_HOTKEY,
    () => {
      if (!checkIsPageCovered()) {
        onRunAll();
      }
    },
    {enabled: isHydrated}
  );
  return {
    id: 'run-all',
    label: isHydrated ? 'Run all' : 'Run all, loading',
    glyph: playGlyph,
    shape: 'icon',
    shortcut: RUN_ALL_HOTKEY,
    isDisabled: !isHydrated,
    onAction: onRunAll
  };
}

/*
 * Helpers.
 */

/**
 * Whether a modal dialog covers the page, as React Aria hides everything outside one. A key that acts on
 * the notebook behind it waits until it closes.
 */
function checkIsPageCovered(): boolean {
  const main = document.querySelector('main');
  return main !== null && main.closest('[aria-hidden="true"], [inert]') !== null;
}
