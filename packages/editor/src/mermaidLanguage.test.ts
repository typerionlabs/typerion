import {expect, test} from 'vitest';

import {listTokens} from '#/diagramTokens.fixture.ts';
import {mermaidLanguage} from '#/mermaidLanguage.ts';

/*
 * Tests.
 */

test('colors a flowchart: its kind, direction, arrows, labels, comments and statements', () => {
  const source = 'flowchart LR\n  %% moons\n  A["Earth"] -->|has| B(Moon)\n  subgraph inner\n  end\n';

  expect(listTokens(mermaidLanguage, source)).toEqual([
    ['flowchart', 'tok-keyword'],
    ['LR', 'tok-atom'],
    ['%% moons', 'tok-comment'],
    ['A', 'tok-variableName'],
    ['[', 'tok-punctuation'],
    ['"Earth"', 'tok-string'],
    [']', 'tok-punctuation'],
    ['-->', 'tok-operator'],
    ['|has|', 'tok-string'],
    ['B', 'tok-variableName'],
    ['(', 'tok-punctuation'],
    ['Moon', 'tok-string'],
    [')', 'tok-punctuation'],
    ['subgraph', 'tok-keyword'],
    ['inner', 'tok-variableName'],
    ['end', 'tok-keyword']
  ]);
});

test("leaves a live value uncolored, inside a label and a sequence's message", () => {
  const source = 'sequenceDiagram\n  A->>B: ${cell.moons.count} moons\n  A["${name}"]\n';
  const tokens = listTokens(mermaidLanguage, source);

  expect(tokens.map(([text]) => text).join(' ')).not.toContain('${');
  expect(tokens).toContainEqual([' moons', 'tok-string']);
  expect(tokens).toContainEqual(['->>', 'tok-operator']);
});

test('keeps a name that starts with `o` or `x` and a dash a name, and still reads a circle-ended arrow', () => {
  const tokens = listTokens(mermaidLanguage, 'flowchart LR\n  x-ray --> o-ring\n  A o--o B\n');

  expect(tokens).toContainEqual(['x-ray', 'tok-variableName']);
  expect(tokens).toContainEqual(['o-ring', 'tok-variableName']);
  expect(tokens).toContainEqual(['o--o', 'tok-operator']);
});
