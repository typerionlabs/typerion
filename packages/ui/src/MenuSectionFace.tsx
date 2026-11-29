import type {ReactNode} from 'react';
import {Header, MenuSection as AriaMenuSection} from 'react-aria-components';
import type {MenuSectionProps as AriaMenuSectionProps} from 'react-aria-components';

import {menu} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type MenuSectionFaceProps<T extends object> = Omit<AriaMenuSectionProps<T>, 'className' | 'style'> & {
  title?: string;
  children: ReactNode;
};

/*
 * Components.
 */

export function MenuSectionFace<T extends object>({title, children, ...props}: MenuSectionFaceProps<T>) {
  return (
    <AriaMenuSection {...props}>
      {title !== undefined && <Header className={menu().heading}>{title}</Header>}
      {children}
    </AriaMenuSection>
  );
}
