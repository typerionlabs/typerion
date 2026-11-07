import {useHotkey} from '@tanstack/react-hotkeys';
import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {IconButton, playGlyph, useIsHydrated} from '@typerionlabs/ui';

/*
 * Constants.
 */

/** Runs every cell of the notebook being edited, from anywhere on the page, as the ▶ does. */
const RUN_ALL_HOTKEY = 'Mod+Shift+Enter' satisfies HotkeyChord;

/*
 * Components.
 */

/** Runs every cell, as a ▶ or by its key from anywhere on the page, unless a dialog covers the page. */
export function RunAllButton({onRunAll}: {readonly onRunAll: () => void}) {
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
  return (
    <IconButton
      glyph={playGlyph}
      label={isHydrated ? 'Run all' : 'Run all, loading'}
      shortcut={RUN_ALL_HOTKEY}
      variant="quiet"
      size="sm"
      isDisabled={!isHydrated}
      onPress={onRunAll}
    />
  );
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
