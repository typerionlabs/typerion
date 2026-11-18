/*
 * Types.
 */

/** How a row's label leads to its preview: `=` for a key or an index, `=>` for a map's key. */
export type ValueSeparator = '=' | '=>';

/**
 * A row of a value tree: a value, with its children while it's open, or a note about the level it sits
 * in, such as how many entries it left out.
 */
export type ValueTreeNode =
  | {
      readonly kind: 'value';
      /** Unique in the whole tree, and the same for the same value across renders. */
      readonly id: string;
      readonly label: string;
      readonly separator: ValueSeparator;
      readonly preview: string;
      readonly isExpandable: boolean;
      /**
       * Shown only while the row is open. A value that opens always has some, if only a note that they
       * are loading, since a row with none has nothing to open.
       */
      readonly children: readonly ValueTreeNode[];
    }
  | {readonly kind: 'note'; readonly id: string; readonly text: string};

export type ValueTreeProps = {
  'aria-label': string;
  nodes: readonly ValueTreeNode[];
  /** The ids of the open rows. */
  expandedIds: ReadonlySet<string>;
  onExpandedChange: (expandedIds: ReadonlySet<string>) => void;
};
