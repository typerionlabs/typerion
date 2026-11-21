import type {ReactNode} from 'react';
import {
  Header,
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuSection as AriaMenuSection,
  MenuTrigger as AriaMenuTrigger,
  Popover,
  Separator
} from 'react-aria-components';
import type {
  MenuItemProps as AriaMenuItemProps,
  MenuProps as AriaMenuProps,
  MenuSectionProps as AriaMenuSectionProps,
  MenuTriggerProps,
  PopoverProps
} from 'react-aria-components';

import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {menu} from '#styled-system/recipes/index.js';
import type {MenuVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type MenuProps<T extends object> = Omit<AriaMenuProps<T>, 'className' | 'style'> &
  Pick<PopoverProps, 'placement' | 'isOpen' | 'onOpenChange' | 'triggerRef'>;

export type MenuItemProps<T extends object> = Pick<MenuVariant, 'tone' | 'iconTone'> &
  Omit<AriaMenuItemProps<T>, 'className' | 'style' | 'children' | 'textValue'> & {
    /** Also what typing its first letters finds. */
    children: string;
    labelOverflow?: MenuVariant['labelOverflow'];
    icon?: Glyph;
    /** With no `icon`, `icon-room` leaves an icon's room, in a menu whose other rows lead with one. */
    lead?: 'none' | 'icon-room';
    iconEnd?: Glyph;
  };

export type MenuSectionProps<T extends object> = Omit<AriaMenuSectionProps<T>, 'className' | 'style'> & {
  title?: string;
  children: ReactNode;
};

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

/** A row of a menu. In a section with a `selectionMode`, the chosen row ends in a check. */
export function MenuItem<T extends object>({
  tone,
  iconTone,
  labelOverflow,
  icon,
  lead = 'none',
  iconEnd,
  children,
  ...props
}: MenuItemProps<T>) {
  const classes = menu({tone, iconTone, labelOverflow});
  return (
    <AriaMenuItem {...props} className={classes.item} textValue={children}>
      {({isSelected}) => (
        <>
          {icon !== undefined && <Icon glyph={icon} className={classes.icon} />}
          {icon === undefined && lead === 'icon-room' && <span className={classes.iconRoom} />}
          <span className={classes.label}>{children}</span>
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

export function MenuSection<T extends object>({title, children, ...props}: MenuSectionProps<T>) {
  return (
    <AriaMenuSection {...props}>
      {title !== undefined && <Header className={menu().heading}>{title}</Header>}
      {children}
    </AriaMenuSection>
  );
}

export function MenuSeparator() {
  return <Separator className={menu().separator} />;
}

export function MenuTrigger(props: MenuTriggerProps) {
  return <AriaMenuTrigger {...props} />;
}
