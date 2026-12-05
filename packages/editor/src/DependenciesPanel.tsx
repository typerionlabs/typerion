import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Lock} from '@typerionlabs/format';
import {computeCellAnchor} from '@typerionlabs/format/text-targets';
import {
  announce,
  Button,
  ButtonLink,
  DisclosureRow,
  Popover,
  PopoverTrigger,
  SidePanel
} from '@typerionlabs/ui';
import {useId, useRef, useState} from 'react';

import {AddPackageForm} from '#/AddPackageForm.tsx';
import {computePackageRows} from '#/dependencyRows.ts';
import type {Dependencies, NodeRow, PackageRow} from '#/dependencyRows.ts';
import {
  cranPinsRemoved,
  panelHeldForReopen,
  panelHoldDropped,
  selectCranUsers,
  selectDependencies
} from '#/state/dependencies.ts';
import {selectCellLanguages} from '#/state/notebook.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import type {NotebookStore} from '#/types/host.ts';
import {VersionChooser} from '#/VersionChooser.tsx';
import type {VersionChooserProps} from '#/VersionChooser.tsx';
import {css} from '#styled-system/css/index.js';
import {link} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

const EMPTY_LOCK = {packages: {}, resolved: {}};
const CHANGED_PIN_REFUSAL = "This notebook couldn't take the changed pin. Reopen it and try again.";
const SOURCE_LABELS = {
  npm: 'npm',
  pypi: 'PyPI',
  cran: 'CRAN, built for webR',
  luarocks: 'LuaRocks'
};
/** What stands where a package's version would, for a node the library holds. */
const NODE_ORIGIN_LABELS = {notebook: 'From the library', constants: 'Comes with Typerion'} as const;
const NODE_KIND_LABELS = {notebook: 'Notebook', constants: 'Constants'} as const;
const NODE_SCHEME = 'typerion:';
/** A published notebook's workspace, such as `@milo`, which belongs to a person, not the library. */
const PERSONAL_WORKSPACE_PREFIX = '@';
const NEW_TAB = '_blank';
/**
 * Every notebook can hold TypeScript, so its section always shows. Python's and R's show once a cell
 * is in that language or the lock pins one of its packages.
 */
const SECTIONS = [
  {title: 'TypeScript', source: 'npm', sources: ['npm'], language: undefined},
  {title: 'Python', source: 'pypi', sources: ['pypi', 'python'], language: 'py'},
  {title: 'R', source: 'cran', sources: ['cran'], language: 'r'},
  {title: 'Lua', source: 'luarocks', sources: ['luarocks'], language: 'lua'}
] as const;

/*
 * Components.
 */

/** Every host's authoring surface for the notebook's pinned packages. */
export function DependenciesPanel({
  api,
  isOpen,
  onClose,
  dependencies,
  store,
  readNodePath
}: {
  readonly api: DraftActionApi;
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly dependencies: Dependencies;
  /** Where the draft is saved, which takes a changed notebook pin the open page can't. */
  readonly store: Pick<NotebookStore, 'save'>;
  /** Where the app shows an imported notebook or constants set, or `undefined` when it can't. */
  readonly readNodePath: (specifier: string) => string | undefined;
}) {
  const [problem, setProblem] = useState<string | undefined>();
  const contentRef = useRef<HTMLDivElement>(null);
  const pendingCell = useRef<string | undefined>(undefined);
  const followCell = (name: string): void => {
    pendingCell.current = name;
    onClose();
  };
  const languages = useEditorSelector(selectCellLanguages);
  const dispatch = useEditorDispatch();
  const finish = (names: readonly string[]): void => {
    setProblem(undefined);
    contentRef.current?.closest('section, [role="dialog"]')?.querySelector<HTMLElement>('h2')?.focus();
    announce(`Removed ${names.join(', ')}.`);
  };
  const fail = (error: unknown): void => {
    setProblem(error instanceof Error ? error.message : String(error));
  };
  const [removingNode, setRemovingNode] = useState<string | undefined>();
  const removePackages = (rows: readonly PackageRow[]): void => {
    try {
      const notebook = api.readNotebook();
      const next = {
        ...notebook,
        lock: {...notebook.lock, packages: computePackagesWithout(notebook.lock, rows)}
      };
      if (api.applySaved(next) !== 'applied') {
        throw new Error(CHANGED_PIN_REFUSAL);
      }
      dispatch(cranPinsRemoved(rows.flatMap(row => (row.source === 'cran' ? [row.name] : []))));
      finish(rows.map(row => row.name));
    } catch (error) {
      fail(error);
    }
  };
  // The open page holds its notebook pins as it opened, so the saved draft takes the change and reopens.
  const removeNotebook = async (specifier: string): Promise<void> => {
    if (removingNode !== undefined) {
      return;
    }
    setRemovingNode(specifier);
    try {
      await api.save();
      dispatch(panelHeldForReopen(api.notebookId));
      await api.replaceSaved(async expected => {
        const {notebook} = readNotebookFile(expected.text);
        if (notebook === undefined) {
          throw new Error(CHANGED_PIN_REFUSAL);
        }
        const answer = await store.save(
          api.notebookId,
          writeNotebookFile({...notebook, lock: computeLockWithoutImport(notebook.lock, specifier)}),
          expected.version
        );
        if (answer.kind !== 'saved') {
          throw new Error(answer.kind === 'refused' ? answer.message : CHANGED_PIN_REFUSAL);
        }
        return {version: answer.version};
      });
      finish([readNodeName(specifier)]);
    } catch (error) {
      dispatch(panelHoldDropped());
      fail(error);
    } finally {
      setRemovingNode(undefined);
    }
  };
  const unusedRows = dependencies.rows.filter(row => row.isUnused);
  // One press for every unused pin, offered once there is more than one.
  const removeUnused =
    unusedRows.length > 1 ? (
      <Button size="sm" onPress={() => removePackages(unusedRows)}>
        Remove unused
      </Button>
    ) : undefined;
  return (
    <SidePanel
      title="Dependencies"
      isOpen={isOpen}
      onClose={onClose}
      actions={removeUnused}
      onExited={() => {
        const name = pendingCell.current;
        pendingCell.current = undefined;
        if (name !== undefined) {
          window.location.hash = computeCellAnchor(name);
        }
      }}
    >
      <div ref={contentRef} className={panelContent}>
        {problem !== undefined && (
          <p role="alert" className={failure}>
            {problem}
          </p>
        )}
        {SECTIONS.map(section => {
          const rows = dependencies.rows.filter(row => section.sources.some(source => source === row.source));
          if (rows.length === 0 && section.language !== undefined && !languages.includes(section.language)) {
            return undefined;
          }
          return (
            <PackageSection
              key={section.source}
              section={section}
              api={api}
              rows={rows}
              onRemove={row => removePackages([row])}
              onFollowCell={followCell}
            />
          );
        })}
        {dependencies.nodes.length > 0 && (
          <section className={panelContent}>
            <h3 className={sectionHeading}>Notebooks and constants</h3>
            <ul className={packageList} aria-label="Notebooks and constants">
              {dependencies.nodes.map(row => (
                <NodeItem
                  key={row.specifier}
                  row={row}
                  path={readNodePath(row.specifier)}
                  isRemoving={removingNode === row.specifier}
                  onRemove={() => void removeNotebook(row.specifier)}
                  onFollowCell={followCell}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
    </SidePanel>
  );
}

/**
 * One imported notebook or constants set, laid out as a package is: its name, where it comes from in
 * the version's place, what it is and who imports it, and a way to open it.
 */
function NodeItem({
  row,
  path,
  isRemoving,
  onRemove,
  onFollowCell
}: {
  readonly row: NodeRow;
  readonly path: string | undefined;
  readonly isRemoving: boolean;
  readonly onRemove: () => void;
  readonly onFollowCell: (name: string) => void;
}) {
  const name = readNodeName(row.specifier);
  const origin = readNodeOrigin(row, name);
  const nodeFailure = readNodeFailure(row, name);
  return (
    <li className={packageItem}>
      <div className={packageHeading}>
        <code>{name}</code>
        {origin !== undefined && <span>{origin}</span>}
      </div>
      <p className={meta}>
        {describeNode(row, name)} · <CellUse names={row.cellNames} onFollow={onFollowCell} />
      </p>
      {(path !== undefined || checkIsNodeUnimported(row)) && (
        <div className={nodeActions}>
          {path !== undefined && (
            <ButtonLink href={path} target={NEW_TAB} size="sm" aria-label={`Open ${name}`}>
              Open
            </ButtonLink>
          )}
          {checkIsNodeUnimported(row) && (
            <Button size="sm" aria-label={`Remove ${name}`} isPending={isRemoving} onPress={onRemove}>
              Remove
            </Button>
          )}
        </div>
      )}
      {nodeFailure !== undefined && <p className={failure}>{nodeFailure}</p>}
    </li>
  );
}

function PackageSection({
  section,
  api,
  rows,
  onRemove,
  onFollowCell
}: {
  readonly section: (typeof SECTIONS)[number];
  readonly api: DraftActionApi;
  readonly rows: readonly PackageRow[];
  readonly onRemove: (row: PackageRow) => void;
  readonly onFollowCell: (name: string) => void;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const groupId = useId();
  const direct = rows.filter(row => row.origin !== 'resolved' || (row.cellNames?.length ?? 0) > 0);
  const indirect = rows.filter(row => row.origin === 'resolved' && (row.cellNames?.length ?? 0) === 0);
  return (
    <section className={languageSection}>
      <div className={languageHeading}>
        <div className={languageTitle}>
          <h3 className={sectionHeading}>{section.title}</h3>
          <span className={registry}>{SOURCE_LABELS[section.source]}</span>
        </div>
        <PopoverTrigger isOpen={isAdding} onOpenChange={setIsAdding}>
          <Button
            ref={addRef}
            size="sm"
            aria-haspopup="dialog"
            aria-label={section.source === 'cran' ? 'Add an R package' : `Add a ${section.title} package`}
          >
            Add
          </Button>
          <Popover
            label={section.source === 'cran' ? 'Add an R package' : `Add a ${section.title} package`}
            placement="bottom end"
            isNonModal
          >
            <AddPackageForm
              api={api}
              source={section.source}
              onDone={() => {
                setIsAdding(false);
                addRef.current?.focus({preventScroll: true});
              }}
            />
          </Popover>
        </PopoverTrigger>
      </div>
      <ul className={packageList} aria-label={`${section.title} packages`}>
        {direct.map(row => (
          <PackageItem
            key={`${row.source}:${row.name}:${row.from ?? ''}`}
            row={row}
            api={api}
            onRemove={() => onRemove(row)}
            onFollowCell={onFollowCell}
          />
        ))}
      </ul>
      {indirect.length > 0 && (
        <>
          <DisclosureRow
            label={`${indirect.length} sub-dependencies`}
            isExpanded={isExpanded}
            controls={isExpanded ? groupId : undefined}
            onPress={() => setIsExpanded(!isExpanded)}
          />
          {isExpanded && (
            <ul
              id={groupId}
              className={`${packageList} ${nestedPackages}`}
              aria-label={`${section.title} sub-dependencies`}
            >
              {indirect.map(row => (
                <PackageItem
                  key={`${row.source}:${row.name}:${row.from ?? ''}`}
                  row={row}
                  api={api}
                  onRemove={() => onRemove(row)}
                  onFollowCell={onFollowCell}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function PackageItem({
  row,
  api,
  onRemove,
  onFollowCell
}: {
  readonly row: PackageRow;
  readonly api: DraftActionApi;
  readonly onRemove: () => void;
  readonly onFollowCell: (name: string) => void;
}) {
  const choice = readVersionChoice(row);
  const description = [describeUse(row), row.failure].filter(text => text !== undefined).join(' · ');
  const fullDescription =
    row.neededBy !== undefined && row.neededBy.length > 0
      ? [`Needed by ${row.neededBy.join(', ')}`, row.failure].filter(text => text !== undefined).join(' · ')
      : description;
  const content = <PackageUse row={row} onFollow={onFollowCell} />;
  return (
    <li className={packageRow}>
      <code className={packageName} title={row.name}>
        {row.name}
      </code>
      {choice !== undefined ? (
        <VersionChooser api={api} {...choice} name={row.name} description={content} />
      ) : (
        <>
          <span className={plainVersion}>{row.version}</span>
          <p className={packageMeta} title={fullDescription}>
            <span aria-hidden={fullDescription !== description || undefined}>{content}</span>
            {fullDescription !== description && <span className={visuallyHidden}>{fullDescription}</span>}
          </p>
        </>
      )}
      {row.isUnused && (
        <Button size="sm" aria-label={`Remove ${row.name}`} onPress={onRemove}>
          Remove
        </Button>
      )}
    </li>
  );
}

function PackageUse({row, onFollow}: {readonly row: PackageRow; readonly onFollow: (name: string) => void}) {
  const usage =
    row.from === undefined && (row.cellNames?.length ?? 0) > 0 ? (
      <CellUse names={row.cellNames ?? []} onFollow={onFollow} />
    ) : (
      describeUse(row)
    );
  return (
    <>
      {usage}
      {row.failure !== undefined && <> · {row.failure}</>}
    </>
  );
}

function CellUse({
  names,
  onFollow
}: {
  readonly names: readonly string[];
  readonly onFollow: (name: string) => void;
}) {
  if (names.length === 0) {
    return <>Not imported by any cell</>;
  }
  return (
    <>
      Used in{' '}
      {names.map((name, index) => (
        <span key={name}>
          {index > 0 && ', '}
          <a
            className={link()}
            href={`#${computeCellAnchor(name)}`}
            onClick={event => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                return;
              }
              event.preventDefault();
              onFollow(name);
            }}
          >
            <code>{name}</code>
          </a>
        </span>
      ))}
    </>
  );
}

/*
 * Styles.
 */

const panelContent = css({display: 'flex', flexDirection: 'column', gap: 'sidePanel.gap'});
const languageSection = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidePanel.gap',
  '& + section': {
    marginTop: 'sidePanel',
    paddingTop: 'sidePanel',
    borderTopWidth: 'control',
    borderTopStyle: 'solid',
    borderTopColor: 'border'
  }
});
const languageHeading = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'control.gap',
  '& > button': {whiteSpace: 'nowrap', flexShrink: '0'}
});
const languageTitle = css({minWidth: 'none'});
const registry = css({fontSize: 'hint', color: 'text.muted'});
const packageRow = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) max-content',
  // Remove shares the metadata row, so a late check result cannot change its height.
  gridTemplateRows: '{sizes.control.sm} {sizes.control.sm}',
  _pointerCoarse: {gridTemplateRows: '{sizes.touchTarget} {sizes.touchTarget}'},
  alignItems: 'center',
  columnGap: 'control.gap',
  rowGap: 'field.gap',
  minWidth: 'none'
});
const packageName = css({
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 'note'
});
const plainVersion = css({
  whiteSpace: 'nowrap',
  textAlign: 'end',
  justifySelf: 'end',
  fontSize: 'control.sm',
  fontVariantNumeric: 'tabular-nums',
  _pointerCoarse: {minHeight: 'touchTarget', display: 'flex', alignItems: 'center'}
});
const packageMeta = css({
  gridColumn: '1',
  minWidth: 'none',
  minHeight: 'readout.line',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 'hint',
  color: 'text.muted'
});
const visuallyHidden = css({srOnly: true});
const packageList = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidePanel',
  listStyle: 'none'
});
const nestedPackages = css({'& > li > code': {marginInlineStart: 'valueTree.indent'}});
const packageItem = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 'field.gap',
  overflowWrap: 'anywhere'
});
const nodeActions = css({display: 'flex', flexWrap: 'wrap', gap: 'control.gap'});
const packageHeading = css({display: 'flex', flexWrap: 'wrap', gap: 'control.gap', fontSize: 'note'});
const sectionHeading = css({fontSize: 'note', fontWeight: 'sectionHeading'});
const meta = css({fontSize: 'hint', color: 'text.muted'});
const failure = css({fontSize: 'hint', color: 'danger'});

/*
 * Hooks.
 */

/** The button and panel share one observation of the last build, without reading live cell text. */
export function useDependencies(): Dependencies {
  const lock = useEditorSelector(state => state.notebook.lock) ?? EMPTY_LOCK;
  const check = useEditorSelector(selectDependencies);
  const cranUsers = useEditorSelector(selectCranUsers);
  const rows = computePackageRows(lock, check, cranUsers);
  const nodes = check?.dependencies?.nodes ?? [];
  const unused = rows.filter(row => row.isUnused).length + nodes.filter(checkIsNodeUnimported).length;
  const failed =
    rows.filter(row => row.failure !== undefined).length +
    nodes.filter(row => row.failure !== undefined).length;
  const attention = [unused === 0 ? '' : `${unused} unused`, failed === 0 ? '' : `${failed} failed`].filter(
    text => text !== ''
  );
  return {rows, nodes, label: ['Dependencies', ...attention].join(', ')};
}

/*
 * Helpers.
 */

/** The lock's package pins without `rows`. Only an unused authored pin, never an included one, goes. */
function computePackagesWithout(lock: Lock, rows: readonly PackageRow[]): Lock['packages'] {
  const packages = {...lock.packages};
  for (const row of rows) {
    if (row.source === 'python' || !row.isUnused) {
      throw new Error('Only an unused authored pin can be removed.');
    }
    packages[row.source] = Object.fromEntries(
      Object.entries(packages[row.source] ?? {}).filter(([name]) => name !== row.name)
    );
  }
  return packages;
}

/** The lock without the pin for `specifier`, and with no `[imports]` table once it holds none. */
function computeLockWithoutImport(lock: Lock, specifier: string): Lock {
  const {imports, ...rest} = lock;
  const kept = Object.entries(imports ?? {}).filter(([pinned]) => pinned !== specifier);
  return kept.length === 0 ? rest : {...rest, imports: Object.fromEntries(kept)};
}

function readNodeName(specifier: string): string {
  return specifier.slice(NODE_SCHEME.length);
}

function readNodeOrigin(row: NodeRow, name: string): string | undefined {
  if (row.kind === undefined || name.startsWith(PERSONAL_WORKSPACE_PREFIX)) {
    return undefined;
  }
  return NODE_ORIGIN_LABELS[row.kind];
}

/**
 * Why a notebook can't be imported. One the resolver never found fails nothing here, since the checker
 * names it at its import, but the row still says why.
 */
function readNodeFailure(row: NodeRow, name: string): string | undefined {
  if (row.kind === undefined && row.failure === undefined && !checkIsNodeUnimported(row)) {
    return `There’s nothing to import at ${name}.`;
  }
  return row.failure;
}

/** A notebook only the lock pins, which a check never looks up, so it's neither found nor missing. */
function checkIsNodeUnimported(row: NodeRow): boolean {
  return row.cellNames.length === 0;
}

function describeNode(row: NodeRow, name: string): string {
  if (row.kind === undefined) {
    return checkIsNodeUnimported(row) ? 'Pinned' : 'Not found';
  }
  return `${NODE_KIND_LABELS[row.kind]}, ${row.title ?? name}`;
}

function describeUse(row: PackageRow): string | undefined {
  if (row.from !== undefined) {
    return `from ${row.from}`;
  }
  if (row.cellNames !== undefined && row.cellNames.length > 0) {
    return `Used in ${row.cellNames.join(', ')}`;
  }
  if (row.isUnused) {
    return 'Not imported by any cell';
  }
  if (row.neededBy !== undefined) {
    if (row.neededBy.length === 0) {
      return undefined;
    }
    const parents = row.neededBy.slice(0, 3).join(', ');
    const remaining = row.neededBy.length - 3;
    return `Needed by ${parents}${remaining > 0 ? ` and ${remaining} more` : ''}`;
  }
  return 'Waiting for a check';
}

function readVersionChoice(row: PackageRow): Pick<VersionChooserProps, 'source' | 'pinned'> | undefined {
  if (row.origin !== 'authored' || row.version === undefined) {
    return undefined;
  }
  if (row.source !== 'npm' && row.source !== 'pypi' && row.source !== 'luarocks') {
    return undefined;
  }
  return {source: row.source, pinned: row.version};
}
