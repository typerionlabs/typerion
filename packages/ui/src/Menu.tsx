import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {createElement, useEffect, useRef, useState} from 'react';
import {
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuTrigger as AriaMenuTrigger,
  Popover,
  Separator
} from 'react-aria-components';
import type {
  MenuItemProps as AriaMenuItemProps,
  MenuProps as AriaMenuProps,
  MenuTriggerProps,
  PopoverProps
} from 'react-aria-components';

import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {useKeyboardPlatform} from '#/KeyboardPlatformProvider.tsx';
import {MenuSectionFace} from '#/MenuSectionFace.tsx';
import type {MenuSectionFaceProps} from '#/MenuSectionFace.tsx';
import {useWhenSheetEntered} from '#/sheetEntry.ts';
import {ShortcutHint} from '#/ShortcutHint.tsx';
import {computeAriaShortcuts} from '#/shortcuts.ts';
import {menu} from '#styled-system/recipes/index.js';
import type {MenuVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type MenuProps<T extends object> = Omit<
  AriaMenuProps<T>,
  | 'className'
  | 'style'
  | 'selectionMode'
  | 'selectedKeys'
  | 'defaultSelectedKeys'
  | 'onSelectionChange'
  | 'disallowEmptySelection'
  | 'escapeKeyBehavior'
> &
  Pick<PopoverProps, 'placement' | 'isOpen' | 'onOpenChange' | 'triggerRef'>;

export type MenuItemProps<T extends object> = Pick<MenuVariant, 'tone'> &
  Omit<AriaMenuItemProps<T>, 'className' | 'style' | 'children' | 'textValue'> & {
    /** Also what typing its first letters finds. */
    children: string;
    labelOverflow?: MenuVariant['labelOverflow'];
    icon?: Glyph;
    /** With no `icon`, `icon-room` leaves an icon's room, in a menu whose other rows lead with one. */
    lead?: 'none' | 'icon-room';
    iconEnd?: Glyph;
    shortcut?: HotkeyChord;
  };

export type MenuSectionProps<T extends object> = Omit<
  MenuSectionFaceProps<T>,
  'selectionMode' | 'selectedKeys' | 'defaultSelectedKeys' | 'onSelectionChange' | 'disallowEmptySelection'
>;

/*
 * Components.
 */

export function Menu<T extends object>({
  placement,
  isOpen,
  onOpenChange,
  triggerRef,
  ...props
}: MenuProps<T>) {
  const classes = menu();
  return (
    <Popover
      className={classes.popover}
      placement={placement}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      triggerRef={triggerRef}
      aria-label={props['aria-label']}
      aria-labelledby={props['aria-labelledby']}
    >
      <AriaMenu {...props} className={classes.list} />
    </Popover>
  );
}

/** A menu row. A selected choice ends in a check. */
export function MenuItem<T extends object>({
  tone,
  labelOverflow,
  icon,
  lead = 'none',
  iconEnd,
  shortcut,
  children,
  ...props
}: MenuItemProps<T>) {
  const platform = useKeyboardPlatform();
  const classes = menu({tone, labelOverflow});
  const tag = props.href === undefined ? 'div' : 'a';
  return (
    <AriaMenuItem
      {...props}
      className={classes.item}
      textValue={children}
      render={
        shortcut === undefined
          ? props.render
          : itemProps =>
              createElement(tag, {
                ...itemProps,
                'aria-keyshortcuts': computeAriaShortcuts(shortcut, platform)
              })
      }
    >
      {({isSelected}) => (
        <>
          {icon !== undefined && <Icon glyph={icon} className={classes.icon} />}
          {icon === undefined && lead === 'icon-room' && <span className={classes.iconRoom} />}
          <span className={classes.label}>{children}</span>
          {shortcut !== undefined && <ShortcutHint shortcut={shortcut} className={classes.trailing} />}
          {isSelected && <Icon glyph={checkGlyph} className={classes.check} />}
          {iconEnd !== undefined && (
            <span className={classes.trailing}>
              <Icon glyph={iconEnd} size="label" />
            </span>
          )}
        </>
      )}
    </AriaMenuItem>
  );
}

export function MenuSection<T extends object>(props: MenuSectionProps<T>) {
  return <MenuSectionFace {...props} selectionMode="none" />;
}

export function MenuSeparator() {
  return <Separator className={menu().separator} />;
}

/** Inside a sheet still sliding in, a press opens the menu once the sheet has arrived. */
export function MenuTrigger({isOpen, defaultOpen = false, onOpenChange, ...props}: MenuTriggerProps) {
  const whenSheetEntered = useWhenSheetEntered();
  const [isOwnOpen, setIsOwnOpen] = useState(defaultOpen);
  const pendingOpen = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => pendingOpen.current?.(), []);
  return (
    <AriaMenuTrigger
      {...props}
      isOpen={isOpen ?? isOwnOpen}
      onOpenChange={isNextOpen => {
        pendingOpen.current?.();
        pendingOpen.current = undefined;
        if (!isNextOpen) {
          setIsOwnOpen(false);
          onOpenChange?.(false);
          return;
        }
        pendingOpen.current = whenSheetEntered(() => {
          setIsOwnOpen(true);
          onOpenChange?.(true);
        });
      }}
    />
  );
}
