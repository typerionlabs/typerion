import {IconButton, Menu, MenuTrigger, settingsGlyph} from '@typerionlabs/ui';

import {useApp} from '#/AppProvider.tsx';
import {CornerMenuItems} from '#/CornerMenuItems.tsx';

/** Keeps the server-painted gear's footprint while exposing app-wide choices. */
export function SettingsCorner() {
  const {prepareDialogs} = useApp();
  return (
    <MenuTrigger>
      <IconButton
        data-early-action="sidebar-settings"
        glyph={settingsGlyph}
        label="Settings"
        variant="quiet"
        onPointerEnter={prepareDialogs}
        onPointerDown={prepareDialogs}
        onFocus={prepareDialogs}
        onPress={event => {
          // A drawer still sliding in moves under this press, and focus must not scroll it.
          if (event.target instanceof HTMLElement) {
            event.target.focus({preventScroll: true});
          }
        }}
      />
      <Menu placement="top start" aria-label="Settings">
        <CornerMenuItems />
      </Menu>
    </MenuTrigger>
  );
}
