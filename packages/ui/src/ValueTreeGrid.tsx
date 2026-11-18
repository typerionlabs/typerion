import {useEffect, useRef, useState} from 'react';
import type {Key} from 'react-aria-components';
import {Button as AriaButton, Tree, TreeItem, TreeItemContent} from 'react-aria-components';

import type {ValueTreeNode, ValueTreeProps} from '#/types/valueTree.ts';
import {computeValueRowName, ValueChevron, ValueRowContent} from '#/ValueRowContent.tsx';
import {valueTree} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/**
 * The tree behind `ValueTree`, loaded apart from the page, since a page shows values at rest first. It
 * takes the focus onto the row `focusAtStart` names, whose control at rest held it as the tree arrived.
 */
export function ValueTreeGrid({
  'aria-label': label,
  nodes,
  expandedIds,
  onExpandedChange,
  focusAtStart
}: ValueTreeProps & {readonly focusAtStart: string | undefined}) {
  const styles = valueTree();
  const treeRef = useRef<HTMLDivElement>(null);
  // Read once, as the tree arrives, so a later render never moves the focus.
  const [startFocus] = useState(focusAtStart);
  useEffect(() => {
    if (startFocus === undefined) {
      return undefined;
    }
    // A frame later, since React Aria draws a tree's rows only once it has gathered them.
    const frame = requestAnimationFrame(() => {
      const rows = treeRef.current?.querySelectorAll<HTMLElement>('[role="row"]') ?? [];
      [...rows].find(row => row.dataset.key === startFocus)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [startFocus]);
  return (
    <Tree
      ref={treeRef}
      aria-label={label}
      className={styles.root}
      expandedKeys={expandedIds}
      onExpandedChange={keys => onExpandedChange(readStringKeys(keys))}
    >
      {nodes.map(node => (
        <ValueTreeRow key={node.id} node={node} expandedIds={expandedIds} />
      ))}
    </Tree>
  );
}

function ValueTreeRow({node, expandedIds}: {node: ValueTreeNode; expandedIds: ReadonlySet<string>}) {
  const styles = valueTree();
  if (node.kind === 'note') {
    return (
      <TreeItem id={node.id} textValue={node.text} className={styles.row}>
        <TreeItemContent>
          <span className={styles.toggle} />
          <span className={styles.note}>{node.text}</span>
        </TreeItemContent>
      </TreeItem>
    );
  }
  const chevron = node.isExpandable ? (
    <AriaButton slot="chevron" className={styles.expander}>
      <ValueChevron isExpanded={expandedIds.has(node.id)} />
    </AriaButton>
  ) : undefined;
  return (
    <TreeItem
      id={node.id}
      textValue={node.label}
      aria-label={computeValueRowName(node.label, node.separator, node.preview)}
      className={styles.row}
      hasChildItems={node.isExpandable}
    >
      <TreeItemContent>
        <ValueRowContent
          label={node.label}
          separator={node.separator}
          preview={node.preview}
          chevron={chevron}
        />
      </TreeItemContent>
      {node.isExpandable &&
        node.children.map(child => <ValueTreeRow key={child.id} node={child} expandedIds={expandedIds} />)}
    </TreeItem>
  );
}

/*
 * Helpers.
 */

/** Every row's id is a string, so React Aria's keys come back as strings. */
function readStringKeys(keys: Iterable<Key>): ReadonlySet<string> {
  return new Set([...keys].map(String));
}
