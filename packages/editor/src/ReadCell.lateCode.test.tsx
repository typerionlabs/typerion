import '#/index.css';
import {countLateCodeReports, withGoneExport} from '@typerionlabs/ui/testing/missing-chunk';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {idleRuntime} from '#/notebookArticle.fixture.tsx';
import {ReadCell} from '#/ReadCell.tsx';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import type * as ValueInspectorModule from '#/ValueInspector.tsx';

/*
 * Constants.
 */

// Whether a later mount draws the values again is the drawn part's own test, in `ui`.
const chunk = vi.hoisted(() => ({isGone: true, loads: 0}));

vi.mock('#/ValueInspector.tsx', async importOriginal =>
  withGoneExport(chunk, await importOriginal<typeof ValueInspectorModule>(), 'ValueInspector')
);

const FINISHED: CellRun = {
  ...IDLE_RUN,
  status: 'finished',
  completedRevision: 1,
  exports: [{name: 'answer', preview: '42'}],
  logs: [{level: 'info', text: 'Computed answer'}]
};

/*
 * Tests.
 */

test("a cell's values whose code is gone leave the rest of its output and say so", async () => {
  const reports = countLateCodeReports();
  const runtime = idleRuntime();
  runtime.runs.update(run => ({...run, cells: new Map([['answer', FINISHED]])}));
  const screen = await render(
    <ol>
      <ReadCell
        entry={{
          id: 'answer',
          cell: {
            name: 'answer',
            language: 'ts',
            source: 'export const answer = 42;',
            read: ['code', 'output']
          }
        }}
        prepared={undefined}
        marks={{citations: new Map(), notes: new Map()}}
        problems={[]}
        runtime={runtime}
      />
    </ol>
  );

  await expect.poll(() => reports.count).toBe(1);
  await expect.element(screen.getByRole('list', {name: 'Console output'})).toBeVisible();
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('treegrid', {name: 'Values of cell answer'}).query()).toBeNull();
});
