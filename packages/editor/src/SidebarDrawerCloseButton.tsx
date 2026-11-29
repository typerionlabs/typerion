import {closeGlyph, IconButton} from '@typerionlabs/ui';
import {useContext} from 'react';

import {ShellContext} from '#/shellContext.ts';
import {SIDEBAR_CHROME, SIDEBAR_HOTKEY} from '#/shellScript.ts';

/** Uses the surrounding sheet's close action and focus-return contract. */
export function SidebarDrawerCloseButton() {
  const shell = useContext(ShellContext);
  if (shell === undefined) {
    return undefined;
  }
  return (
    <IconButton
      glyph={closeGlyph}
      label={SIDEBAR_CHROME.closeLabel}
      shortcut={SIDEBAR_HOTKEY}
      slot="close"
      variant="quiet"
    />
  );
}
