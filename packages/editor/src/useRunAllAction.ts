import {useHotkey} from '@tanstack/react-hotkeys';
import {playGlyph, useIsHydrated} from '@typerionlabs/ui';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';

import {checkIsPageCovered} from '#/lib/appHotkeys.ts';
import {useRunValue} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';
import {SHORTCUTS} from '#/shortcuts.ts';
import type {NotebookMode, PageAction} from '#/types/chrome.ts';

/*
 * Constants.
 */

/** Runs every cell of the notebook being edited, from anywhere on the page, as the ▶ does. */
const RUN_ALL_HOTKEY = SHORTCUTS.runAll.keys[0];

/**
 * Runs every cell by its edit-mode bar action or key, unless a dialog covers the page. Both wait for
 * the page to hydrate and the runtime to say it's ready, and say so meanwhile.
 */
export function useRunAllAction(onRunAll: () => void, runs: RunStore, mode: NotebookMode): PageAction {
  const isReady = useRunValue(runs, run => run.load === 'ready');
  const isHydrated = useIsHydrated();
  const canRun = mode === 'edit' && isHydrated && isReady;
  useHotkey(
    RUN_ALL_HOTKEY,
    event => {
      const target = event.target;
      if (
        checkHasCoveringDialog() ||
        (target instanceof HTMLElement &&
          ((target.isContentEditable && target.closest('[data-cell-editor]') === null) ||
            target instanceof HTMLTextAreaElement ||
            (target instanceof HTMLInputElement &&
              !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file'].includes(
                target.type
              ))))
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onRunAll();
    },
    {
      enabled: canRun,
      capture: true,
      ignoreInputs: false,
      preventDefault: false,
      stopPropagation: false,
      platform: readKeyboardPlatform()
    }
  );
  return {
    id: 'run-all',
    label: canRun ? 'Run all' : 'Run all, loading',
    glyph: playGlyph,
    glyphTone: 'accent',
    shape: 'icon',
    shortcut: RUN_ALL_HOTKEY,
    isDisabled: !canRun,
    onAction: onRunAll
  };
}

/*
 * Helpers.
 */

/** React Aria popovers also name a dialog, but only modal frames cover notebook shortcuts. */
function checkHasCoveringDialog(): boolean {
  if (!checkIsPageCovered()) {
    return false;
  }
  for (const dialog of document.querySelectorAll<HTMLElement>(
    'dialog:modal, [role="dialog"], [role="alertdialog"]'
  )) {
    if (dialog.checkVisibility({visibilityProperty: true}) && !dialog.hasAttribute('data-placement')) {
      return true;
    }
  }
  return false;
}
