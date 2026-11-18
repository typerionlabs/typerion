import {useState} from 'react';
import {Provider} from 'react-redux';

import {CellEditor} from '#/CellEditor.tsx';
import type {CellAuthoring} from '#/CellHeading.tsx';
import type {CellProblem} from '#/cellProblems.ts';
import {CellView} from '#/CellView.tsx';
import {createRunStore, useCellRun} from '#/runStore.ts';
import {ReadyRuntime} from '#/runtimeLoad.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';
import type {CellEditorLinks} from '#/types/source.ts';

/*
 * Constants.
 */

/** A cell the author leaves as it is. */
export const IDLE_AUTHORING: CellAuthoring = {
  isRenaming: false,
  onRenamingChange: () => undefined,
  validateName: () => undefined,
  onRename: () => undefined,
  actions: {
    readParts: ['output'],
    onReadPartsChange: () => undefined,
    isPreview: false,
    onTogglePreview: () => undefined,
    onRename: () => undefined,
    onAddBelow: () => undefined,
    onMoveUp: undefined,
    onMoveDown: undefined,
    onDelete: () => undefined
  }
};

/** An editor whose notebook asks and hears nothing. */
export const IDLE_LINKS: CellEditorLinks = {
  onSourceChange: () => undefined,
  onRun: () => undefined,
  languageService: undefined,
  onViewChange: () => undefined
};

const FIXABLE_SOURCE = 'export const total = PLACES;';

/** The fixes the fixable cell's one problem offers, the second too long for a phone's line. */
export const FIXABLE_TITLES = [
  'Import PLACES from cell:config',
  'Import PLACES from cell:a-cell-whose-name-is-long-enough-to-wrap-on-a-phone-screen'
] as const;

/** An unknown name in the fixable cell's source, with an import fix for each of `FIXABLE_TITLES`. */
export const FIXABLE_PROBLEM: CellProblem = {
  from: 21,
  to: 27,
  line: 1,
  column: 22,
  severity: 'error',
  message: "Cannot find name 'PLACES'.",
  code: 'TS2304',
  isTypeError: true,
  fixes: FIXABLE_TITLES.map(title => ({
    kind: 'edit',
    title,
    edits: [{from: 0, to: 0, insert: 'import {PLACES} from "x";\n'}]
  }))
};

/*
 * Components.
 */

/** A TypeScript cell with one problem that offers two fixes, read in its editor and its problem list. */
export function FixableCell({
  onApplyFix,
  problem = FIXABLE_PROBLEM
}: {
  onApplyFix: NonNullable<CellEditorLinks['onApplyFix']>;
  problem?: CellProblem;
}) {
  const [store] = useState(createEditorStore);
  const [runs] = useState(createRunStore);
  const run = useCellRun(runs, 'fixable');
  const cell = {name: 'fixable', language: 'ts' as const, source: FIXABLE_SOURCE};
  return (
    <Provider store={store}>
      <ReadyRuntime>
        <CellView
          cell={cell}
          notebookExports={undefined}
          problems={[problem]}
          run={run}
          runBlock={undefined}
          edits="unedited"
          renderView={undefined}
          figure={undefined}
          links={{...IDLE_LINKS, onApplyFix}}
          authoring={IDLE_AUTHORING}
          onStop={() => undefined}
          onControlChange={() => undefined}
          onInspectValue={async () => undefined}
          renderSource={links => (
            <CellEditor
              cell={cell}
              readSource={() => FIXABLE_SOURCE}
              problems={[problem]}
              checkedSource={FIXABLE_SOURCE}
              links={links}
            />
          )}
        />
      </ReadyRuntime>
    </Provider>
  );
}
