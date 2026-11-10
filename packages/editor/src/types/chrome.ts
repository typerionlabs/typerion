import type {Glyph, IconButtonProps} from '@typerionlabs/ui';
import type {ReactNode} from 'react';

/** One operation, shared by its bar button and its narrow-bar menu item. */
export type PageAction = {
  readonly id: string;
  readonly label: string;
  readonly glyph?: Glyph;
  readonly shape?: 'button' | 'icon';
  readonly shortcut?: IconButtonProps['shortcut'];
  readonly isDisabled?: boolean;
  readonly isPending?: boolean;
  readonly onAction: () => void;
};

export type PageFrameProps = {
  readonly title: string;
  readonly heading?: ReactNode;
  readonly actions?: readonly PageAction[];
  readonly primary?: PageAction;
  readonly children: ReactNode;
};

export type ShellChrome = {
  readonly isSidebarShown: boolean;
  readonly isDrawerOpen: boolean;
  readonly mode: 'column' | 'drawer';
  readonly toggleSidebar: () => void;
  readonly closeDrawer: () => void;
};
