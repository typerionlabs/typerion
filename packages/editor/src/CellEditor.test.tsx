import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {CellEditor} from '#/CellEditor.tsx';
import type {CellEditorLinks} from '#/CellEditor.tsx';
import type {CellEditorLanguage} from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';

/*
 * Constants.
 */

const SOURCE = 'const a: string = 1;';

const PHONE_WIDTH = 390;

/** An editor whose notebook asks and hears nothing. */
const IDLE_LINKS: CellEditorLinks = {
  onSourceChange: () => undefined,
  onRun: () => undefined,
  languageService: undefined,
  onViewChange: () => undefined
};

const PHONE_HEIGHT = 844;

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

test('a long line typed on a phone shows its start again once the author moves on', async () => {
  await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
  const screen = await render(
    <>
      <Editor checkedSource={SOURCE} />
      <button type="button">Elsewhere</button>
    </>
  );
  const content = await vi.waitFor(() => {
    const found = screen.container.querySelector<HTMLElement>('.cm-content');
    if (found === null) {
      throw new Error('CodeMirror hasn’t replaced its stand-in yet.');
    }
    return found;
  });
  await userEvent.click(content);
  await userEvent.keyboard('{End} // a comment long enough to run past a phone’s width');
  const scroller = screen.container.querySelector<HTMLElement>('.cm-scroller')!;
  expect(scroller.scrollLeft).toBeGreaterThan(0);

  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));

  expect(scroller.scrollLeft).toBe(0);
});

test("a Python cell's source is colored as Python, and a block's next line indents four spaces", async () => {
  const {content, sources} = await pressEnterAtEnd('py', 'def f():');

  const keyword = [...content.querySelectorAll('span')].find(span => span.textContent === 'def');
  // Highlighting wraps each token in a span of its style's class. Plain text has none.
  expect(keyword?.className).toMatch(/\S/);
  expect(sources.at(-1)).toBe('def f():\n    ');
});

test("a TypeScript block's next line indents two spaces", async () => {
  const {sources} = await pressEnterAtEnd('ts', 'function f() {');

  expect(sources.at(-1)).toBe('function f() {\n  ');
});

test.each(['md', 'data', 'r', 'sql'] as const)(
  'a %s cell accepts edits without a code grammar',
  async language => {
    const {content, sources} = await pressEnterAtEnd(language, 'plain source');
    expect(sources.at(-1)).toBe('plain source\n');
    expect(document.activeElement).toBe(content);
    expect(content.querySelectorAll('.cm-line span')).toHaveLength(0);
  }
);

/*
 * Components.
 */

function Editor({checkedSource}: {checkedSource: string}) {
  return (
    <CellEditor
      cellName="a"
      language="ts"
      initialSource={SOURCE}
      readSource={() => SOURCE}
      problems={[PROBLEM]}
      checkedSource={checkedSource}
      links={IDLE_LINKS}
    />
  );
}

/*
 * Helpers.
 */

/**
 * An editor of `language` on `source`, with Enter pressed at its end, and every source it reported.
 * @sideEffect Renders the editor and types in it.
 */
async function pressEnterAtEnd(
  language: CellEditorLanguage,
  source: string
): Promise<{readonly content: HTMLElement; readonly sources: readonly string[]}> {
  const sources: {current: readonly string[]} = {current: []};
  const screen = await render(
    <CellEditor
      cellName="a"
      language={language}
      initialSource={source}
      readSource={() => source}
      problems={[]}
      checkedSource={undefined}
      links={{
        ...IDLE_LINKS,
        onSourceChange: next => {
          sources.current = [...sources.current, next];
        }
      }}
    />
  );
  const content = await vi.waitFor(() => {
    const found = screen.container.querySelector<HTMLElement>('.cm-content');
    if (found === null) {
      throw new Error('CodeMirror hasn’t replaced its stand-in yet.');
    }
    return found;
  });
  await userEvent.click(content);
  await userEvent.keyboard('{End}{Enter}');
  return {content, sources: sources.current};
}
