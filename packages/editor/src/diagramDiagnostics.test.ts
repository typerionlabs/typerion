import {expect, it} from 'vitest';

import {computeDiagramProblems} from '#/diagramDiagnostics.ts';
import {drawDiagram} from '#/diagramRendering.ts';
import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Tests.
 */

it('marks the line Mermaid names, counted from the fence, in the words its drawing shows', async () => {
  const source = 'Steps.\n\n```mermaid\nflowchart LR\n  a --> b -->\n```\n';
  const [problem, ...rest] = await computeDiagramProblems(source);
  expect(rest).toEqual([]);
  expect(problem?.message).toBe('Mermaid can’t read line 2 of this diagram.');
  expect(source.slice(problem?.from, problem?.to)).toBe('  a --> b -->');
  expect(problem?.line).toBe(5);
}, 30_000);

it('marks the line Graphviz names, and a live value in a quoted label reads as a word', async () => {
  const source = '```dot\ndigraph {\n  a [label="${cell.n} rows"]\n  a -> }\n```';
  const [problem, ...rest] = await computeDiagramProblems(source);
  expect(rest).toEqual([]);
  expect(problem?.message).toBe('Graphviz can’t read line 3 of this diagram.');
  expect(source.slice(problem?.from, problem?.to)).toBe('  a -> }');
}, 30_000);

it('marks a live value outside a quoted label, and passes a diagram whose value sits in one', async () => {
  const source = '```dot\ndigraph { a [label="${cell.n} rows"]; ${cell.name} -> b }\n```';
  const [problem, ...rest] = await computeDiagramProblems(source);
  expect(rest).toEqual([]);
  expect(source.slice(problem?.from, problem?.to)).toBe('${cell.name}');
  expect(problem?.message).toMatch(/^Live DOT values work only inside quoted text labels/);

  const quoted = '```dot\ndigraph { a [label="${cell.n} rows"]; a -> b }\n```';
  expect(await computeDiagramProblems(quoted)).toEqual([]);
}, 30_000);

it('fails a diagram exactly when the page fails to draw it, in both languages and past the size limit', async () => {
  const long = `digraph { ${Array.from({length: 9000}, (_, index) => `n${index};`).join(' ')} }`;
  const cases = [
    {language: 'dot', source: 'digraph { a -> b }'},
    {language: 'dot', source: 'digraph { a -> }'},
    {language: 'dot', source: long},
    {language: 'mermaid', source: 'flowchart LR\n  a --> b'},
    {language: 'mermaid', source: 'flowchart LR\n  a --> b -->'}
  ] as const;
  const verdicts = await Promise.all(
    cases.map(async ({language, source}) => {
      const checked = await computeDiagramProblems(`\`\`\`${language}\n${source}\n\`\`\`\n`);
      const drawn = await drawDiagram({language, source}, 'light');
      return {isChecked: checked.length === 0, isDrawn: 'svg' in drawn};
    })
  );
  expect(verdicts).toEqual([
    {isChecked: true, isDrawn: true},
    {isChecked: false, isDrawn: false},
    {isChecked: false, isDrawn: false},
    {isChecked: true, isDrawn: true},
    {isChecked: false, isDrawn: false}
  ]);
}, 60_000);

it('leaves a fence inside a note unchecked, since the page shows it as text and never draws it', async () => {
  const source = 'See [^n].\n\n[^n]: A broken one:\n    ```dot\n    digraph { a -> }\n    ```\n';
  const template = await renderTextTemplate(source);
  expect(template.slots.some(slot => 'diagram' in slot)).toBe(false);
  expect(await computeDiagramProblems(source)).toEqual([]);
}, 30_000);

it.each([0, 1, 2, 3])(
  'checks a fence indented %i spaces after a note exactly when the page draws it',
  async indent => {
    const pad = ' '.repeat(indent);
    const source = `See [^n].\n\n[^n]: A broken one:\n${pad}\`\`\`dot\n${pad}digraph { a -> }\n${pad}\`\`\`\n`;
    const template = await renderTextTemplate(source);
    const isDrawn = template.slots.some(slot => 'diagram' in slot);
    expect((await computeDiagramProblems(source)).length > 0).toBe(isDrawn);
  },
  30_000
);
