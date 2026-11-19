import {useEffect, useEffectEvent, useLayoutEffect, useRef, useState} from 'react';
import type {CSSProperties, PointerEvent, RefObject} from 'react';

import {createLazyPart, useLazyPart} from '#/lazyPart.ts';
import type {LazyPart} from '#/lazyPart.ts';
import {useWhenNearScreen} from '#/nearScreen.ts';
import type {ValueTreeNode, ValueTreeProps} from '#/types/valueTree.ts';
import {useIsHydrated} from '#/useIsHydrated.ts';
import {computeValueRowName, ValueChevron, ValueRowContent} from '#/ValueRowContent.tsx';
import type {ValueTreeGrid} from '#/ValueTreeGrid.tsx';
import {valueTree} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

type ValueTreeGridPart = LazyPart<typeof ValueTreeGrid>;

/** What a resting row's control does, once the page has hydrated and can honor it. */
type RowControl = {
  readonly onOpen: () => void;
  readonly onPressStart: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly onFocusChange: (isFocused: boolean) => void;
};

/** Whether the tree is wanted, and how many presses asked for it, so each press tries a failed load anew. */
type Want = {readonly state: 'none' | 'wanted' | 'failed'; readonly attempt: number};

/*
 * Constants.
 */

/** Loaded apart from the page, so a page pays for the tree only once its values are wanted. */
const VALUE_TREE_GRID: ValueTreeGridPart = createLazyPart(() =>
  import('#/ValueTreeGrid.tsx').then(module => module.ValueTreeGrid)
);

/** The level React Aria gives the rows at the top. */
const TOP_LEVEL = 1;

/*
 * Components.
 */

/**
 * Values to open level by level, as a tree a keyboard walks with the arrow keys, Home, End and typing a
 * key's first letters, and a pointer or a finger opens by pressing a row. Every word shows as text.
 *
 * The rows show at rest from the server's markup on, open rows with their children as the tree draws
 * them, and become the tree in the same boxes once they near the screen after the page hydrates, so
 * nothing moves. React Aria draws a tree's rows a frame or more
 * after the tree, once it has gathered them, so the rows at rest stay until the tree's rows stand in their
 * place. A row offers to open only once the page has hydrated, and a press on it then opens it and loads
 * the tree at once. A tree that fails to load leaves the rows at rest, and loads again on the next press,
 * or when the rows next come back to the screen.
 */
export function ValueTree(props: ValueTreeProps) {
  return <LazyValueTree {...props} part={VALUE_TREE_GRID} />;
}

/** `ValueTree`, loading its tree from `part`. */
export function LazyValueTree({
  part,
  ...props
}: ValueTreeProps & {readonly part: LazyPart<typeof ValueTreeGrid>}) {
  const {nodes, expandedIds, onExpandedChange} = props;
  // A value with no rows has no tree to load, and its hidden tree would never draw a row to swap in.
  const hasRows = nodes.length > 0;
  const hostRef = useRef<HTMLDivElement>(null);
  const isHydrated = useIsHydrated();
  const [want, setWant] = useState<Want>({state: 'none', attempt: 0});
  // The row whose control holds focus, which the tree's row takes over when the tree replaces it.
  const [focusedId, setFocusedId] = useState<string | undefined>(undefined);
  const {loaded: Grid} = useLazyPart(part, want.state === 'wanted', () => setWant(fail), want.attempt);
  const isMounted = Grid !== undefined && hasRows;
  const {gridRef, isDrawn} = useTreeArrival(isMounted, focusedId);
  useWhenNearScreen(hostRef, isHydrated && hasRows && want.state !== 'wanted', () => setWant(wake), {
    start: want.state === 'failed' ? 'onReturn' : 'now'
  });

  /** @sideEffect Opens the row in the caller's open rows and loads the tree anew. */
  const open = (nodeId: string): void => {
    setWant(retry);
    if (!expandedIds.has(nodeId)) {
      onExpandedChange(new Set([...expandedIds, nodeId]));
    }
  };

  /**
   * A press that the tree's arrival interrupts, by taking the row's control away before the press ends,
   * still opens the row as it ends on the rows, which would otherwise lose the control's own click.
   * @sideEffect Loads the tree, and listens for the press's end until it comes.
   */
  const startPress = (nodeId: string, event: PointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) {
      return;
    }
    setWant(retry);
    const pressEnd = new AbortController();
    const endPress = (upEvent: Event): void => {
      pressEnd.abort();
      if (upEvent.target instanceof Node && hostRef.current?.contains(upEvent.target) === true) {
        open(nodeId);
      }
    };
    window.addEventListener('pointerup', endPress, {signal: pressEnd.signal});
    window.addEventListener('pointercancel', () => pressEnd.abort(), {signal: pressEnd.signal});
  };

  const controlRow = (nodeId: string): RowControl => ({
    onOpen: () => open(nodeId),
    onPressStart: event => startPress(nodeId, event),
    onFocusChange: isFocused => setFocusedId(isFocused ? nodeId : undefined)
  });

  return (
    <div ref={hostRef}>
      {!(isMounted && isDrawn) && (
        <div className={valueTree().root} role="list" aria-label={props['aria-label']}>
          {listShownRows(nodes, expandedIds, TOP_LEVEL).map(({node, level}) => (
            <RestingRow
              key={node.id}
              node={node}
              level={level}
              isExpanded={expandedIds.has(node.id)}
              control={isHydrated ? controlRow(node.id) : undefined}
            />
          ))}
        </div>
      )}
      {isMounted && (
        <div ref={gridRef} hidden={!isDrawn}>
          <Grid {...props} />
        </div>
      )}
    </div>
  );
}

/**
 * A row as the tree draws it at `level`. It offers to open only while `control` can honor the press, so
 * before hydration it reads as a leaf, in the same box. A row that opens is named once, by its control.
 */
function RestingRow({
  node,
  level,
  isExpanded,
  control
}: {
  node: ValueTreeNode;
  level: number;
  isExpanded: boolean;
  control: RowControl | undefined;
}) {
  const styles = valueTree();
  const levelStyle = {'--tree-item-level': level} as CSSProperties;
  if (node.kind === 'note') {
    return (
      <div role="listitem" className={styles.row} style={levelStyle}>
        <span className={styles.toggle} />
        <span className={styles.note}>{node.text}</span>
      </div>
    );
  }
  const name = computeValueRowName(node.label, node.separator, node.preview);
  const opener = node.isExpandable ? control : undefined;
  const chevron =
    opener === undefined ? undefined : (
      <span className={styles.expander}>
        <ValueChevron isExpanded={isExpanded} />
      </span>
    );
  return (
    <div
      role="listitem"
      aria-label={opener === undefined ? name : undefined}
      className={styles.row}
      style={levelStyle}
      data-has-child-items={node.isExpandable || undefined}
    >
      <ValueRowContent
        label={node.label}
        separator={node.separator}
        preview={node.preview}
        chevron={chevron}
      />
      {opener !== undefined && (
        <button
          type="button"
          className={styles.opener}
          aria-label={name}
          aria-expanded={isExpanded}
          onPointerDown={opener.onPressStart}
          onClick={opener.onOpen}
          onFocus={() => opener.onFocusChange(true)}
          onBlur={() => opener.onFocusChange(false)}
        />
      )}
    </div>
  );
}

/*
 * Helpers.
 */

/** The rows the tree shows, in its order: each row, then, while it's open, its children a level down. */
function listShownRows(
  nodes: readonly ValueTreeNode[],
  expandedIds: ReadonlySet<string>,
  level: number
): readonly {readonly node: ValueTreeNode; readonly level: number}[] {
  return nodes.flatMap(node => [
    {node, level},
    ...(node.kind === 'value' && node.isExpandable && expandedIds.has(node.id)
      ? listShownRows(node.children, expandedIds, level + 1)
      : [])
  ]);
}

/**
 * Whether the loaded tree has drawn its rows under `gridRef`, as React Aria does a frame or more after the
 * tree itself. As they arrive, the row `focusedId` names takes the focus, read before the removal of its
 * control at rest can blur it.
 * @sideEffect Observes the tree's descendants until its rows arrive, then moves the focus.
 */
function useTreeArrival(
  isLoaded: boolean,
  focusedId: string | undefined
): {readonly gridRef: RefObject<HTMLDivElement | null>; readonly isDrawn: boolean} {
  const gridRef = useRef<HTMLDivElement>(null);
  const [isDrawn, setIsDrawn] = useState(false);
  useEffect(() => {
    const box = gridRef.current;
    if (!isLoaded || isDrawn || box === null) {
      return undefined;
    }
    const check = (): void => {
      if (box.querySelector('[role="row"]') !== null) {
        setIsDrawn(true);
      }
    };
    const observer = new MutationObserver(check);
    observer.observe(box, {childList: true, subtree: true});
    check();
    return () => observer.disconnect();
  }, [isLoaded, isDrawn]);
  const handFocus = useEffectEvent(() => {
    const rows = gridRef.current?.querySelectorAll<HTMLElement>('[role="row"]') ?? [];
    [...rows].find(row => row.dataset.key === focusedId)?.focus();
  });
  useLayoutEffect(() => {
    if (isDrawn) {
      handFocus();
    }
  }, [isDrawn]);
  return {gridRef, isDrawn};
}

function wake(want: Want): Want {
  return {state: 'wanted', attempt: want.attempt};
}

function retry(want: Want): Want {
  return {state: 'wanted', attempt: want.attempt + 1};
}

function fail(want: Want): Want {
  return {state: 'failed', attempt: want.attempt};
}
