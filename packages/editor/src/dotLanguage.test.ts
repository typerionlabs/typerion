import {expect, test} from 'vitest';

import {listTokens} from '#/diagramTokens.fixture.ts';
import {dotLanguage} from '#/dotLanguage.ts';

/*
 * Tests.
 */

test('colors a graph: keywords, edges, attributes, quoted and HTML labels, and every comment', () => {
  const source =
    'digraph G {\n  // moons\n  /* a\n  b */\n  Earth -> Moon [label="has", weight=2];\n  n [label=<<b>x</b>>];\n}\n';

  expect(listTokens(dotLanguage, source)).toEqual([
    ['digraph', 'tok-keyword'],
    ['G', 'tok-variableName'],
    ['{', 'tok-punctuation'],
    ['// moons', 'tok-comment'],
    ['/* a', 'tok-comment'],
    ['  b */', 'tok-comment'],
    ['Earth', 'tok-variableName'],
    ['->', 'tok-operator'],
    ['Moon', 'tok-variableName'],
    ['[', 'tok-punctuation'],
    ['label', 'tok-propertyName'],
    ['=', 'tok-operator'],
    ['"has"', 'tok-string'],
    [',', 'tok-punctuation'],
    ['weight', 'tok-propertyName'],
    ['=', 'tok-operator'],
    ['2', 'tok-number'],
    [']', 'tok-punctuation'],
    [';', 'tok-punctuation'],
    ['n', 'tok-variableName'],
    ['[', 'tok-punctuation'],
    ['label', 'tok-propertyName'],
    ['=', 'tok-operator'],
    ['<<b>x</b>>', 'tok-string'],
    [']', 'tok-punctuation'],
    [';', 'tok-punctuation'],
    ['}', 'tok-punctuation']
  ]);
});

test('leaves a live value inside a quoted label uncolored', () => {
  const tokens = listTokens(dotLanguage, 'graph {\n  a [label="${cell.moons.name} b"];\n}\n');

  expect(tokens.map(([text]) => text).join(' ')).not.toContain('${');
  expect(tokens).toContainEqual(['"', 'tok-string']);
  expect(tokens).toContainEqual([' b"', 'tok-string']);
});
