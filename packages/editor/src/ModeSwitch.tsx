import {useHotkey} from '@tanstack/react-hotkeys';
import {editGlyph, previewGlyph, SegmentedControl, useIsHydrated} from '@typerionlabs/ui';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';

import {checkIsPageCovered, MODE_HOTKEY} from '#/lib/appHotkeys.ts';
import type {NotebookMode} from '#/types/chrome.ts';

/*
 * Constants.
 */

/** Edit and Preview, by the names and icons the bar's switch and a narrow bar's ⋮ both give them. */
export const MODE_OPTIONS = [
  {id: 'edit', label: 'Edit', icon: editGlyph},
  {id: 'read', label: 'Preview', icon: previewGlyph}
] as const;

/*
 * Components.
 */

/** The notebook's editor or article, named by its icon tooltips and lasting shortcut. */
export function ModeSwitch({
  mode,
  onModeChange,
  isDisabled = false
}: {
  readonly mode: NotebookMode;
  readonly onModeChange: (mode: NotebookMode) => void;
  readonly isDisabled?: boolean;
}) {
  const isHydrated = useIsHydrated();
  useHotkey(
    MODE_HOTKEY,
    () => {
      if (!checkIsPageCovered()) {
        onModeChange(mode === 'edit' ? 'read' : 'edit');
      }
    },
    {enabled: isHydrated && !isDisabled, platform: readKeyboardPlatform()}
  );
  return (
    <SegmentedControl
      label="Mode"
      options={MODE_OPTIONS}
      show="icon"
      shortcut={MODE_HOTKEY}
      selected={mode}
      onChange={onModeChange}
      isDisabled={isDisabled}
    />
  );
}
