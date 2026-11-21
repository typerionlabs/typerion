import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Lock} from '@typerionlabs/format';
import {announce, Button, ButtonLink, SidePanel} from '@typerionlabs/ui';
import {useRef, useState} from 'react';

import {AddPackageForm} from '#/AddPackageForm.tsx';
import {computePackageRows} from '#/dependencyRows.ts';
import type {Dependencies, NodeRow, PackageRow} from '#/dependencyRows.ts';
import {
  cranPinsRemoved,
  packageVersionChosen,
  panelHeldForReopen,
  panelHoldDropped,
  selectCranUsers,
  selectDependencies,
  selectPackageChoice
} from '#/state/dependencies.ts';
import {selectCellLanguages} from '#/state/notebook.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import type {NotebookStore} from '#/types/host.ts';
import {VersionChooser} from '#/VersionChooser.tsx';
import type {VersionChooserProps} from '#/VersionChooser.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const EMPTY_LOCK = {packages: {}, resolved: {}};
const CHANGED_PIN_REFUSAL = "This notebook couldn't take the changed pin. Reopen it and try again.";
const SOURCE_LABELS = {
  npm: 'npm',
  pypi: 'PyPI',
  cran: 'CRAN, built for webR',
  python: "Comes with Typerion's Python"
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
  {title: 'R', source: 'cran', sources: ['cran'], language: 'r'}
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
  const isEmpty = dependencies.rows.length === 0 && dependencies.nodes.length === 0;
  // One press for every unused pin, offered once there is more than one.
  const removeUnused =
    unusedRows.length > 1 ? (
      <Button size="sm" onPress={() => removePackages(unusedRows)}>
        Remove unused
      </Button>
    ) : undefined;
  return (
    <SidePanel title="Dependencies" isOpen={isOpen} onClose={onClose} actions={removeUnused}>
      <div ref={contentRef} className={panelContent}>
        <p className={meta}>
          {isEmpty
            ? 'Nothing imported yet. A cell that imports a package adds it here, pinned to its newest version, and one that imports a notebook adds that.'
            : 'Each package is pinned to the version every reader of this notebook runs.'}
        </p>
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
  onRemove
}: {
  readonly row: NodeRow;
  readonly path: string | undefined;
  readonly isRemoving: boolean;
  readonly onRemove: () => void;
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
        {describeNode(row, name)} · {describeNodeUse(row)}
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
  onRemove
}: {
  readonly section: (typeof SECTIONS)[number];
  readonly api: DraftActionApi;
  readonly rows: readonly PackageRow[];
  readonly onRemove: (row: PackageRow) => void;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  return (
    <section className={panelContent}>
      <div className={packageHeading}>
        <h3 className={sectionHeading}>{section.title}</h3>
        <Button
          ref={addRef}
          size="sm"
          aria-label={section.source === 'cran' ? 'Add an R package' : `Add a ${section.title} package`}
          aria-expanded={isAdding}
          onPress={() => setIsAdding(!isAdding)}
        >
          Add
        </Button>
      </div>
      {isAdding && (
        <AddPackageForm
          api={api}
          source={section.source}
          onDone={() => {
            setIsAdding(false);
            addRef.current?.focus();
          }}
        />
      )}
      {rows.length === 0 && <p className={meta}>None yet.</p>}
      <ul className={packageList} aria-label={`${section.title} packages`}>
        {rows.map(row => (
          <PackageItem
            key={`${row.source}:${row.name}:${row.from ?? ''}`}
            row={row}
            api={api}
            onRemove={() => onRemove(row)}
          />
        ))}
      </ul>
    </section>
  );
}

function PackageItem({
  row,
  api,
  onRemove
}: {
  readonly row: PackageRow;
  readonly api: DraftActionApi;
  readonly onRemove: () => void;
}) {
  const choosing = useEditorSelector(selectPackageChoice);
  const dispatch = useEditorDispatch();
  const isChoosing = choosing?.source === row.source && choosing.name === row.name;
  const versionRef = useRef<HTMLButtonElement>(null);
  const choice = readVersionChoice(row);
  return (
    <li className={packageItem}>
      <div className={packageHeading}>
        <code>{row.name}</code>
        {choice !== undefined ? (
          <Button
            ref={versionRef}
            size="sm"
            aria-expanded={isChoosing}
            aria-label={`${row.name}, pinned to ${row.version}. Change version`}
            onPress={() => {
              if (isChoosing) {
                dispatch(packageVersionChosen(undefined));
                return;
              }
              dispatch(packageVersionChosen({source: choice.source, name: row.name}));
            }}
          >
            {row.version}
          </Button>
        ) : (
          <span>{row.version}</span>
        )}
      </div>
      <p className={meta}>
        {SOURCE_LABELS[row.source]} · {describeUse(row)}
      </p>
      {row.failure !== undefined && <p className={failure}>{row.failure}</p>}
      {row.isUnused && (
        <Button size="sm" aria-label={`Remove ${row.name}`} onPress={onRemove}>
          Remove
        </Button>
      )}
      {isChoosing && choice !== undefined && (
        <VersionChooser
          key={row.version}
          api={api}
          {...choice}
          name={row.name}
          onDone={() => {
            dispatch(packageVersionChosen(undefined));
            versionRef.current?.focus();
          }}
        />
      )}
    </li>
  );
}

/*
 * Styles.
 */

const panelContent = css({display: 'flex', flexDirection: 'column', gap: 'sidePanel.gap'});
const packageList = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidePanel',
  listStyle: 'none'
});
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
    return `Nothing lives at ${name}, so there is nothing to import.`;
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

function describeNodeUse(row: NodeRow): string {
  return row.cellNames.length === 0 ? 'Not imported by any cell' : `Used in ${row.cellNames.join(', ')}`;
}

function describeUse(row: PackageRow): string {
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
    return row.neededBy.length === 0 ? 'Needed by another package' : `Needed by ${row.neededBy.join(', ')}`;
  }
  return 'Waiting for a check';
}

function readVersionChoice(row: PackageRow): Pick<VersionChooserProps, 'source' | 'pinned'> | undefined {
  if (row.origin !== 'authored' || row.version === undefined) {
    return undefined;
  }
  if (row.source !== 'npm' && row.source !== 'pypi') {
    return undefined;
  }
  return {source: row.source, pinned: row.version};
}
