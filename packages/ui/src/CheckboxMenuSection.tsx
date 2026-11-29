import {MenuSectionFace} from '#/MenuSectionFace.tsx';
import type {MenuSectionFaceProps} from '#/MenuSectionFace.tsx';

/*
 * Types.
 */

export type CheckboxMenuSectionProps<T extends object> = Omit<
  MenuSectionFaceProps<T>,
  'selectionMode' | 'shouldCloseOnSelect'
>;

/*
 * Components.
 */

/** Independent choices that keep their menu open while toggled. */
export function CheckboxMenuSection<T extends object>(props: CheckboxMenuSectionProps<T>) {
  return <MenuSectionFace {...props} selectionMode="multiple" shouldCloseOnSelect={false} />;
}
