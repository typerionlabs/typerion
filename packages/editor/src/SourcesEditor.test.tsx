import '#/index.css';
import axe from 'axe-core';
import {Provider} from 'react-redux';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import type {CellProblem} from '#/cellProblems.ts';
import {SourcesEditor} from '#/SourcesEditor.tsx';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

const SOURCE = '@article{paper, title = {A measured result}}';
const PROBLEM: CellProblem = {
  from: SOURCE.indexOf('paper'),
  to: SOURCE.indexOf('paper') + 'paper'.length,
  line: 1,
  column: SOURCE.indexOf('paper') + 1,
  severity: 'warning',
  message: 'This source is not cited.',
  code: undefined,
  isTypeError: false
};

/*
 * Tests.
 */

test('edits real BibTeX, preserves the mounted editor and undo, and runs the current parent callback', async () => {
  const store = createEditorStore();
  const current = {source: SOURCE};
  const onSourceChange = vi.fn((source: string) => {
    current.source = source;
  });
  const onRun = vi.fn();
  const props = {
    source: SOURCE,
    readSource: () => current.source,
    problems: [],
    onSourceChange,
    onRun
  };
  const screen = await render(
    <Provider store={store}>
      <main>
        <h1>Notebook</h1>
        <SourcesEditor {...props} />
      </main>
    </Provider>
  );
  const content = await waitForEditor(screen.container);
  expect(document.activeElement).not.toBe(content);
  expect(screen.container.querySelector('textarea')).toBeNull();
  const keyword = [...content.querySelectorAll('span')].find(span => span.textContent === '@article');
  expect(keyword?.className).toMatch(/\S/);
  await userEvent.click(content);
  await userEvent.keyboard('{ControlOrMeta>}{End}{/ControlOrMeta}{Enter}a note');
  expect(current.source).toBe(`${SOURCE}\na note`);
  const nextRun = vi.fn();
  await screen.rerender(
    <Provider store={store}>
      <main>
        <h1>Notebook</h1>
        <SourcesEditor {...props} source={current.source} onRun={nextRun} />
      </main>
    </Provider>
  );
  expect(screen.container.querySelector('.cm-content')).toBe(content);
  await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
  expect(current.source).not.toContain('a note');
  await userEvent.keyboard('{ControlOrMeta>}{Enter}{/ControlOrMeta}');
  expect(nextRun).toHaveBeenCalledOnce();
  expect(onRun).not.toHaveBeenCalled();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test.each([
  {label: 'LF', prefix: ''},
  {label: 'CRLF', prefix: '\r\n'},
  {label: 'astral prefix and multiple CRLFs', prefix: '% 🛰\r\n\r\n'}
])('underlines and reveals source spans with $label', async ({prefix}) => {
  const source = prefix + SOURCE;
  const problem = {
    ...PROBLEM,
    from: prefix.length + PROBLEM.from,
    to: prefix.length + PROBLEM.to,
    line: prefix.split('\n').length
  };
  const screen = await render(
    <Provider store={createEditorStore()}>
      <main>
        <h1>Notebook</h1>
        <SourcesEditor
          source={source}
          readSource={() => source}
          problems={[problem]}
          onSourceChange={vi.fn()}
          onRun={vi.fn()}
        />
      </main>
    </Provider>
  );
  const content = await waitForEditor(screen.container);
  await vi.waitFor(() =>
    expect(screen.container.querySelector('.cm-lintRange-warning')?.textContent).toBe('paper')
  );
  const reveal = screen.getByRole('button', {name: /This source is not cited/});
  await userEvent.click(reveal);
  expect(document.activeElement).toBe(content);
  expect(window.getSelection()?.toString()).toBe('paper');
  expect((await axe.run(screen.container)).violations).toEqual([]);
  await screen.unmount();
});

/*
 * Helpers.
 */

async function waitForEditor(container: HTMLElement): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const content = container.querySelector<HTMLElement>('.cm-content');
    if (content === null) {
      throw new Error('CodeMirror has not replaced its stand-in yet.');
    }
    return content;
  });
}
