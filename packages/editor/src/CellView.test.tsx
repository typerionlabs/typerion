import '#/index.css';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import type {CellEditorLinks} from '#/CellEditor.tsx';
import type {CellEditorLanguage} from '#/cellEditorView.ts';
import type {CellAuthoring} from '#/CellHeading.tsx';
import {CellView} from '#/CellView.tsx';
import {IDLE_RUN} from '#/runStates.ts';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';

/*
 * Constants.
 */

/** A Python cell that reads a TypeScript cell's export, and one whose loop never ends. */
const NOTEBOOK = `---
typerion: 1
title: 'Python'
summary: ''
---

\`\`\`ts {#source}
export const count = 21;
\`\`\`

\`\`\`py {#doubled}
from cell.source import count

doubled = count * 2

__all__ = ['doubled']
\`\`\`

\`\`\`py {#spin}
while True:
    pass
\`\`\`
`;

/** Pyodide loads live from jsDelivr on the first Python run, which takes a while on a slow network. */
const PYODIDE_TIMEOUT_MS = 60_000;

/** How long a Python cell runs before it offers to stop, and a margin for the offer to draw. */
const STILL_RUNNING_TIMEOUT_MS = 20_000;

const TEST_TIMEOUT_MS = 120_000;

/** A cell the author leaves as it is. */
const IDLE_AUTHORING: CellAuthoring = {
  isRenaming: false,
  onRenamingChange: () => undefined,
  validateName: () => undefined,
  onRename: () => undefined,
  actions: {
    onRename: () => undefined,
    onAddBelow: () => undefined,
    onMoveUp: undefined,
    onMoveDown: undefined,
    onDelete: () => undefined
  }
};

/** An editor whose notebook asks and hears nothing. */
const IDLE_LINKS: CellEditorLinks = {
  onSourceChange: () => undefined,
  onRun: () => undefined,
  languageService: undefined,
  onViewChange: () => undefined
};

/*
 * Tests.
 */

test(
  'a Python cell reads a TypeScript export, and one that never ends offers a Stop that ends it, said in its status',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
      timeout: PYODIDE_TIMEOUT_MS
    });
    const spin = screen.getByRole('article', {name: 'Cell spin'});

    await userEvent.click(screen.getByRole('button', {name: 'Run cell source'}));

    await waitForText(
      screen.getByRole('region', {name: 'Output of cell doubled'}),
      /doubled42/,
      PYODIDE_TIMEOUT_MS
    );
    await expect.element(spin.getByTitle('Python')).toHaveTextContent('PY');
    const stop = spin.getByRole('button', {name: 'Stop cell spin'});
    await expect.element(stop, {timeout: STILL_RUNNING_TIMEOUT_MS}).toBeVisible();
    expect(spin.element().textContent).toContain('Still running');
    await userEvent.click(stop);
    await waitForText(spin, /Stopped after 1\d s\./, STILL_RUNNING_TIMEOUT_MS);
  },
  TEST_TIMEOUT_MS
);

test('a Python cell offers Stop once it has run 10 s, and a TypeScript cell never does', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  try {
    const python = await render(<RunningCell language="py" />);
    const typescript = await render(<RunningCell language="ts" />);

    await vi.advanceTimersByTimeAsync(9999);
    await settleRender();
    expect(python.container.textContent).not.toContain('Stop');
    await vi.advanceTimersByTimeAsync(1);

    await expect.element(python.getByRole('button', {name: 'Stop cell running'})).toBeVisible();
    expect(typescript.container.textContent).not.toContain('Stop');
  } finally {
    vi.useRealTimers();
  }
});

/*
 * Helpers.
 */

/** Waits until `locator`'s text matches `pattern`, as the runtime's messages arrive. */
async function waitForText(locator: Locator, pattern: RegExp, timeout: number): Promise<void> {
  await vi.waitFor(() => expect(locator.element().textContent).toMatch(pattern), {timeout});
}

/** A cell whose run is under way. */
function RunningCell({language}: {language: CellEditorLanguage}) {
  return (
    <CellView
      cellName="running"
      language={language}
      initialSource=""
      readSource={() => ''}
      problems={[]}
      checkedSource={undefined}
      run={{...IDLE_RUN, status: 'running'}}
      runBlock={undefined}
      edits="unedited"
      view={undefined}
      figure={undefined}
      links={IDLE_LINKS}
      authoring={IDLE_AUTHORING}
      onStop={() => undefined}
      onControlChange={() => undefined}
    />
  );
}

/** Two frames, by which React has drawn what a timer set. */
async function settleRender(): Promise<void> {
  for (const _frame of [0, 1]) {
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
}
