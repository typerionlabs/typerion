import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {CellEditor} from '#/CellEditor.tsx';
import type {CellProblem} from '#/cellProblems.ts';

/*
 * Constants.
 */

const SOURCE = 'const a: string = 1;';

const PROBLEM: CellProblem = {
  from: 6,
  to: 7,
  line: 1,
  column: 7,
  severity: 'error',
  message: "Type 'number' is not assignable to type 'string'.",
  code: 'TS2322'
};

/*
 * Tests.
 */

test('problems found in older text are left to the next check, not drawn at offsets that moved', async () => {
  const screen = await render(<Editor checkedSource={`// a line typed since\n${SOURCE}`} />);
  await vi.waitFor(() => expect(screen.container.querySelector('.cm-content')).not.toBeNull());
  expect(screen.container.querySelector('.cm-lintRange-error')).toBeNull();

  await screen.rerender(<Editor checkedSource={SOURCE} />);
  await vi.waitFor(() =>
    expect(screen.container.querySelector('.cm-lintRange-error')?.textContent).toBe('a')
  );
});

/*
 * Components.
 */

function Editor({checkedSource}: {checkedSource: string}) {
  return (
    <CellEditor
      cellName="a"
      initialSource={SOURCE}
      readSource={() => SOURCE}
      problems={[PROBLEM]}
      checkedSource={checkedSource}
      onSourceChange={() => undefined}
      onRun={() => undefined}
    />
  );
}
