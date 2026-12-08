import type {Glyph, IconButtonProps} from '@typerionlabs/ui';
import type {ReactElement, ReactNode} from 'react';

export type NotebookMode = 'edit' | 'read';

/** Which of Edit and Preview the notebook shows, and how to change it. */
export type PageModes = {
  readonly mode: NotebookMode;
  readonly onModeChange: (mode: NotebookMode) => void;
  readonly isDisabled: boolean;
  /** The mode the page is laid out in, when it trails `mode` while the chosen presentation prepares. */
  readonly layout?: NotebookMode;
  /** Removed controls still count toward the bar's collapse threshold. */
  readonly hiddenActionCount?: number;
};

/** One operation, shared by its bar button and its narrow-bar menu item. */
export type PageAction = {
  readonly id: string;
  readonly label: string;
  readonly glyph?: Glyph;
  readonly glyphTone?: IconButtonProps['glyphTone'];
  readonly shape?: 'button' | 'icon';
  readonly shortcut?: IconButtonProps['shortcut'];
  readonly isDisabled?: boolean;
  readonly isPending?: boolean;
  /** Whether the persistent panel this action toggles is currently shown. */
  readonly isPressed?: boolean;
  /** Whether a command's panel is expanded, without giving the command toggle semantics. */
  readonly isExpanded?: boolean;
  /** A menu the action opens over the page, whose control stays active while it is open. */
  readonly menu?: {readonly isOpen: boolean};
  /** A completed copy is confirmed on the folded menu's button too. */
  readonly copyConfirmation?: {readonly isCopied: boolean; readonly clear: () => void};
  /** Prepares the action's surface without opening it. */
  readonly onPrepare?: () => void;
  /** `anchor` is the control pressed: the action's own button, or the narrow bar's ⋮ that held it. */
  readonly onAction: (anchor: HTMLElement) => void;
};

export type PageFrameProps = {
  readonly title: string;
  /** Public pages outside `AppProvider` supply their home link and own their document metadata. */
  readonly homeHref?: string;
  /** Persistent links beside the page controls, including on narrow screens. */
  readonly headerLinks?: ReactNode;
  /** What the bar's home link holds in place of the wordmark, on a public page with its own lockup. */
  readonly lockup?: ReactElement;
  /** `brand` replaces the title with the sidebar lockup on phones and omits it at wider widths. */
  readonly barTitle?: 'visible' | 'hidden' | 'brand';
  /** Replaces the plain bar title without changing the page heading. */
  readonly titleMenu?: ReactNode;
  /** Where the page's edits stand, such as a draft's saves, beside its title. */
  readonly status?: ReactNode;
  readonly heading?: ReactNode;
  /** The notebook's Edit and Preview: a switch in the bar, and a choice in a narrow bar's ⋮. */
  readonly modes?: PageModes;
  readonly actions?: readonly PageAction[];
  readonly primary?: PageAction;
  /** Docked beside the page under its bar, as a side panel is, so the bar keeps the window's width. */
  readonly beside?: ReactNode;
  /** Introductory page information follows content, or rests at the viewport's padded bottom. */
  readonly footer?: ReactNode;
  readonly children: ReactNode;
};

export type ShellChrome = {
  readonly isSidebarShown: boolean;
  readonly isDrawerOpen: boolean;
  readonly mode: 'column' | 'drawer';
  readonly toggleSidebar: () => void;
  readonly closeDrawer: () => void;
  readonly prepareSidebar?: () => void;
};
