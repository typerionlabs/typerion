import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {idleRuntime} from '#/notebookArticle.fixture.tsx';
import {ReadCell} from '#/ReadCell.tsx';
import type {ReaderCell, ReaderProblem} from '#/types/reader.ts';

/*
 * Constants.
 */

const LANGUAGES: readonly ReaderCell['language'][] = ['ts', 'py', 'r', 'sql', 'md', 'data'];
const PROBLEMS: readonly ReaderProblem[] = [
  {from: 0, line: 1, column: 1, message: `Cannot resolve '${'package-name'.repeat(80)}'.`}
];

/*
 * Tests.
 */

test.each([1600, 390])('every reader cell wraps problems inside its code column at %i px', async width => {
  const runtime = idleRuntime();
  const screen = await render(
    <ol style={{width}}>
      {LANGUAGES.map(language => (
        <ReadCell
          key={language}
          entry={{id: language, cell: {name: language, language, source: '', read: ['code']}}}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={PROBLEMS}
          runtime={runtime}
        />
      ))}
    </ol>
  );
  for (const language of LANGUAGES) {
    const cell = screen.getByRole('listitem', {name: `Cell ${language}`, exact: true}).element();
    const code = cell.firstElementChild!.getBoundingClientRect();
    const problems = cell.querySelector<HTMLElement>('[aria-label="Cell problems"]')!;
    const box = problems.getBoundingClientRect();
    expect(box.left).toBe(code.left);
    expect(box.right).toBe(code.right);
    expect(problems.scrollWidth).toBeLessThanOrEqual(problems.clientWidth);
  }
});
