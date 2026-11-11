/*
 * Types.
 */

/** A part of the front page, in the order it lists them. */
export type LibrarySection =
  | 'start'
  | 'cells'
  | 'packages'
  | 'chart-types'
  | 'articles'
  | 'web'
  | 'libraries';

/** Something in the library another notebook imports by `<workspace>/<name>`. */
export type LibraryNode = {
  readonly kind: 'notebook' | 'constants';
  readonly workspace: string;
  readonly name: string;
  readonly section: LibrarySection;
  readonly title: string;
  readonly summary: string;
};
