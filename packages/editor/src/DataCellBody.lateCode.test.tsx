import '#/index.css';
import {readNotebookFile} from '@typerionlabs/format';
import {countLateCodeReports, withGoneExport} from '@typerionlabs/ui/testing/missing-chunk';
import {Provider} from 'react-redux';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {DataCellBody} from '#/DataCellBody.tsx';
import type * as GridModule from '#/DataGrid.tsx';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

const chunk = vi.hoisted(() => ({isGone: true, loads: 0}));

vi.mock('#/DataGrid.tsx', async importOriginal =>
  withGoneExport(chunk, await importOriginal<typeof GridModule>(), 'DataGrid')
);

const NOTEBOOK = `---
typerion: 1
title: Observations
summary: ''
---

\`\`\`csv {#observations}
name,count
milo,1
\`\`\`
`;

/*
 * Tests.
 */

test('a data grid whose code is gone keeps its data in view, says so, and a press loads it again', async () => {
  const reports = countLateCodeReports();
  const cell = readNotebookFile(NOTEBOOK).notebook?.cells[0];
  if (cell?.language !== 'data') {
    throw new Error('The fixture must open a data cell.');
  }
  const screen = await render(
    <Provider store={createEditorStore()}>
      <DataCellBody
        cell={cell}
        onChange={() => undefined}
        onActionsChange={() => undefined}
        links={{
          onSourceChange: () => undefined,
          onRun: () => undefined,
          languageService: undefined,
          onViewChange: () => undefined
        }}
      />
    </Provider>
  );
  const standIn = screen.getByRole('region', {name: 'Data of cell observations'});

  await expect.poll(() => reports.count).toBe(1);
  expect(standIn.element().textContent).toContain('milo,1');

  chunk.isGone = false;
  await userEvent.click(standIn);

  await expect.poll(() => screen.container.querySelector('[data-grid-stand-in]')).toBeNull();
  expect(chunk.loads).toBe(2);
});
