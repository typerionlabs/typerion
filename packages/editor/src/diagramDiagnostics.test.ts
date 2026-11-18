import {expect, it} from 'vitest';

import {computeDiagramProblems} from '#/diagramDiagnostics.ts';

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
