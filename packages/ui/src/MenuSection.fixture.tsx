import type {ReactNode} from 'react';

import {Button} from '#/Button.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';

/*
 * Constants.
 */

export const SECTION_ITEMS = [
  <MenuItem key="code" id="code">
    Code
  </MenuItem>,
  <MenuItem key="output" id="output">
    Output
  </MenuItem>
];

/*
 * Components.
 */

export function MenuSectionHost({children}: {children: ReactNode}) {
  return (
    <MenuTrigger>
      <Button>View</Button>
      <Menu>{children}</Menu>
    </MenuTrigger>
  );
}
