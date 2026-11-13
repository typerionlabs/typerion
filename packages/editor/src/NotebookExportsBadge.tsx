import {Button, Popover, PopoverTrigger} from '@typerionlabs/ui';

import {useClipboardCopy} from '#/lib/clipboardCopy.ts';
import {CENTERED_CAPS} from '#/lib/headerText.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * Marks the cell whose exports are the notebook's, which another notebook gets by importing this one.
 * Its card lists the names and the import line to copy. A notebook with no address to import it by,
 * such as a draft, lists its names with no word of importing.
 */
export function NotebookExportsBadge({
  names,
  importText
}: {
  names: readonly string[];
  /** The line that imports them, or `undefined` for a notebook with no address, such as a draft. */
  importText: string | undefined;
}) {
  return (
    <PopoverTrigger>
      <BadgeButton hasExports={names.length > 0} />
      <Popover label="Notebook exports" placement="bottom start">
        <ExportsCard names={names} importText={importText} />
      </Popover>
    </PopoverTrigger>
  );
}

function BadgeButton({hasExports}: {hasExports: boolean}) {
  if (!hasExports) {
    return (
      <Button size="sm" variant="chip" labelOverflow="truncates" className={badge}>
        <span className={centeredCaps}>No exports</span>
      </Button>
    );
  }
  // One name at every width, which holds the shorter word a narrow header shows.
  return (
    <Button
      size="sm"
      variant="chip"
      labelOverflow="truncates"
      className={badge}
      aria-label="Notebook exports"
    >
      <span className={badgeFull}>Notebook exports</span>
      <span className={badgeShort}>Exports</span>
    </Button>
  );
}

/** What the notebook shares, for its badge and for the menu row that stands in for it. */
export function ExportsCard({names, importText}: {names: readonly string[]; importText: string | undefined}) {
  const isAddressed = importText !== undefined;
  if (names.length === 0) {
    return (
      <p className={cardText}>
        {isAddressed
          ? 'A notebook shares what the code cell it ends with exports. This one exports nothing, so a notebook that imports it gets nothing.'
          : 'A notebook exports what the code cell it ends with exports. This one exports nothing.'}
      </p>
    );
  }
  return (
    <>
      <p className={cardText}>
        {isAddressed
          ? 'A notebook that imports this one gets these names.'
          : 'This notebook exports these names.'}
      </p>
      <ul className={nameList} aria-label="Exported names">
        {names.map(name => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      {isAddressed && <ImportLine importText={importText} />}
    </>
  );
}

/** The import line, and Copy, whose change to Copied a screen reader hears once. */
function ImportLine({importText}: {importText: string}) {
  const {isCopied, copy} = useClipboardCopy(importText);
  return (
    <div className={importRow}>
      <code className={importLine}>{importText}</code>
      <Button size="sm" onPress={copy}>
        {isCopied ? 'Copied' : 'Copy'}
      </Button>
      <span className={css({srOnly: true})} role="status">
        {isCopied ? 'Copied' : ''}
      </span>
    </div>
  );
}

/*
 * Styles.
 */

/** Beside a status that is a word, below its container size, the cell's menu holds the same card. */
const badge = css({
  flex: 'none',
  '@cellHeader/exportsDown': {'[data-status-kind=word] &': {display: 'none'}}
});

const badgeFull = css({...CENTERED_CAPS, '@cellHeader/fullLabelsDown': {display: 'none'}});

const badgeShort = css({...CENTERED_CAPS, display: 'none', '@cellHeader/fullLabelsDown': {display: 'block'}});

const centeredCaps = css(CENTERED_CAPS);

const cardText = css({fontSize: 'note'});

const nameList = css({fontFamily: 'code', fontSize: 'code'});

const importRow = css({display: 'flex', alignItems: 'center', gap: 'cell.gap', minWidth: 'none'});

const importLine = css({
  minWidth: 'none',
  overflowX: 'auto',
  fontFamily: 'code',
  fontSize: 'code',
  whiteSpace: 'pre'
});
