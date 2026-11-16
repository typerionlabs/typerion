import {announce, Button, SidePanel} from '@typerionlabs/ui';
import {useRef, useState} from 'react';

import {AddPackageForm} from '#/AddPackageForm.tsx';
import {computePackageRows} from '#/dependencyRows.ts';
import type {Dependencies, PackageRow} from '#/dependencyRows.ts';
import {packageVersionChosen, selectDependencies, selectPackageChoice} from '#/state/dependencies.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import {VersionChooser} from '#/VersionChooser.tsx';
import type {VersionChooserProps} from '#/VersionChooser.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const EMPTY_LOCK = {packages: {}, resolved: {}};
const SOURCE_LABELS = {
  npm: 'npm',
  pypi: 'PyPI',
  cran: 'CRAN, built for webR',
  python: "Comes with Typerion's Python"
};
const SECTIONS = [
  {title: 'TypeScript', source: 'npm', sources: ['npm']},
  {title: 'Python', source: 'pypi', sources: ['pypi', 'python']},
  {title: 'R', source: 'cran', sources: ['cran']}
] as const;

/*
 * Components.
 */

/** Every host's authoring surface for the notebook's pinned packages. */
export function DependenciesPanel({
  api,
  isOpen,
  onClose,
  dependencies
}: {
  readonly api: DraftActionApi;
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly dependencies: Dependencies;
}) {
  const [problem, setProblem] = useState<string | undefined>();
  const contentRef = useRef<HTMLDivElement>(null);
  const remove = (row: PackageRow): void => {
    try {
      const notebook = api.readNotebook();
      if (row.source === 'python' || !row.isUnused) {
        throw new Error('Only an unused authored pin can be removed.');
      }
      const packages = Object.fromEntries(
        Object.entries(notebook.lock.packages[row.source] ?? {}).filter(([name]) => name !== row.name)
      );
      const next = {
        ...notebook,
        lock: {...notebook.lock, packages: {...notebook.lock.packages, [row.source]: packages}}
      };
      if (api.applySaved(next) !== 'applied') {
        throw new Error("This notebook couldn't take the changed pin. Reopen it and try again.");
      }
      setProblem(undefined);
      contentRef.current?.closest('section, [role="dialog"]')?.querySelector<HTMLElement>('h2')?.focus();
      announce(`Removed ${row.name}.`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <SidePanel title="Dependencies" isOpen={isOpen} onClose={onClose}>
      <div ref={contentRef} className={panelContent}>
        <p className={meta}>Each package stays pinned until you change or remove it.</p>
        {problem !== undefined && (
          <p role="alert" className={failure}>
            {problem}
          </p>
        )}
        {SECTIONS.map(section => (
          <PackageSection
            key={section.source}
            section={section}
            api={api}
            rows={dependencies.rows.filter(row => section.sources.some(source => source === row.source))}
            onRemove={remove}
          />
        ))}
        {dependencies.nodes.length > 0 && (
          <section className={panelContent}>
            <h3 className={sectionHeading}>Notebooks and constants</h3>
            <ul className={packageList} aria-label="Notebooks and constants">
              {dependencies.nodes.map(row => (
                <li key={row.specifier} className={packageItem}>
                  <code>{row.specifier}</code>
                  <p className={meta}>
                    {row.kind ?? 'Not found'} · Used in {row.cellNames.join(', ')}
                  </p>
                  {row.failure !== undefined && <p className={failure}>{row.failure}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </SidePanel>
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
      {rows.length === 0 && <p className={meta}>Nothing imported yet.</p>}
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
const packageHeading = css({display: 'flex', flexWrap: 'wrap', gap: 'control.gap', fontSize: 'note'});
const sectionHeading = css({fontSize: 'note', fontWeight: 'sectionHeading'});
const meta = css({fontSize: 'hint', color: 'text.muted'});
const failure = css({fontSize: 'hint', color: 'danger'});

/*
 * Helpers.
 */

/** The button and panel share one observation of the last build, without reading live cell text. */
export function useDependencies(): Dependencies {
  const lock = useEditorSelector(state => state.notebook.lock) ?? EMPTY_LOCK;
  const check = useEditorSelector(selectDependencies);
  const rows = computePackageRows(lock, check);
  const nodes = check?.dependencies?.nodes ?? [];
  const unused = rows.filter(row => row.isUnused).length;
  const failed =
    rows.filter(row => row.failure !== undefined).length +
    nodes.filter(row => row.failure !== undefined).length;
  const attention = [unused === 0 ? '' : `${unused} unused`, failed === 0 ? '' : `${failed} failed`].filter(
    text => text !== ''
  );
  return {rows, nodes, label: ['Dependencies', ...attention].join(', ')};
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
  if (row.origin === 'resolved') {
    return 'Resolved dependency';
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
