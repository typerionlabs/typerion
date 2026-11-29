import {MenuSectionFace} from '#/MenuSectionFace.tsx';
import type {MenuSectionFaceProps} from '#/MenuSectionFace.tsx';

/*
 * Types.
 */

export type RadioMenuSectionProps<T extends object> = Omit<
  MenuSectionFaceProps<T>,
  'selectionMode' | 'shouldCloseOnSelect'
>;

/*
 * Components.
 */

/** A single choice whose activation closes its menu. */
export function RadioMenuSection<T extends object>(props: RadioMenuSectionProps<T>) {
  return <MenuSectionFace {...props} selectionMode="single" shouldCloseOnSelect />;
}
