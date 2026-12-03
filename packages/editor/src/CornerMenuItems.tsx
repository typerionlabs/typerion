import {infoGlyph, keyboardGlyph, MenuItem, settingsGlyph} from '@typerionlabs/ui';

import {useApp} from '#/AppProvider.tsx';
import {SHORTCUTS} from '#/shortcuts.ts';

/** App-wide choices shared by the default corner and host menus. */
export function CornerMenuItems({choose}: {readonly choose?: (action: () => void) => void}) {
  const {host, openSettings, openShortcuts} = useApp();
  return (
    <>
      <MenuItem id="settings" icon={settingsGlyph} onAction={() => (choose ?? runAction)(openSettings)}>
        Settings
      </MenuItem>
      <MenuItem
        id="shortcuts"
        icon={keyboardGlyph}
        shortcut={SHORTCUTS.shortcuts.keys[0]}
        onAction={() => (choose ?? runAction)(openShortcuts)}
      >
        {SHORTCUTS.shortcuts.label}
      </MenuItem>
      {host.paths.about !== undefined && (
        <MenuItem
          id="about"
          icon={infoGlyph}
          onAction={() => (choose ?? runAction)(() => host.navigate(host.paths.about!))}
        >
          About
        </MenuItem>
      )}
    </>
  );
}

/*
 * Helpers.
 */

/** @sideEffect Opens the selected app dialog after its menu closes. */
function runAction(action: () => void): void {
  action();
}
