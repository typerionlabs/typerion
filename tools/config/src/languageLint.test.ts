import {expect, test} from 'vite-plus/test';

import {checkIsForbiddenLanguageComparison} from '#/languageLint.ts';
import type {SyntaxNode} from '#/languageLint.ts';

/*
 * Types.
 */

type Case = {
  readonly name: string;
  readonly node: SyntaxNode;
  readonly filename?: string;
  readonly expected: boolean;
};

/*
 * Constants.
 */

const MEMBER = {type: 'MemberExpression', property: {type: 'Identifier', name: 'language'}};
const LITERAL = {type: 'Literal', value: 'py'};
const COMPARISON = {type: 'BinaryExpression', operator: '===', left: MEMBER, right: LITERAL};
const SOURCE_PATH = '/repo/packages/editor/src/cellEditing.ts';

const CASES: readonly Case[] = [
  {name: 'literal equality', node: COMPARISON, expected: true},
  {
    name: 'reversed inequality',
    node: {...COMPARISON, operator: '!==', left: LITERAL, right: MEMBER},
    expected: true
  },
  {
    name: 'computed language',
    node: {
      ...COMPARISON,
      left: {type: 'MemberExpression', computed: true, property: {type: 'Literal', value: 'language'}}
    },
    expected: true
  },
  {
    name: 'optional member',
    node: {...COMPARISON, left: {type: 'ChainExpression', expression: MEMBER}},
    expected: true
  },
  {
    name: 'cast literal',
    node: {...COMPARISON, right: {type: 'TSAsExpression', expression: LITERAL}},
    expected: true
  },
  {
    name: 'satisfies expression',
    node: {...COMPARISON, left: {type: 'TSSatisfiesExpression', expression: MEMBER}},
    expected: true
  },
  {
    name: 'static template',
    node: {...COMPARISON, right: {type: 'TemplateLiteral', expressions: []}},
    expected: true
  },
  {
    name: 'dynamic template',
    node: {
      ...COMPARISON,
      right: {type: 'TemplateLiteral', expressions: [{type: 'Identifier', name: 'value'}]}
    },
    expected: false
  },
  {
    name: 'capability comparison',
    node: {...COMPARISON, left: {type: 'MemberExpression', property: {type: 'Identifier', name: 'kind'}}},
    expected: false
  },
  {
    name: 'variable comparison',
    node: {...COMPARISON, right: {type: 'Identifier', name: 'language'}},
    expected: false
  },
  {name: 'non-equality operator', node: {...COMPARISON, operator: 'in'}, expected: false},
  {
    name: 'own language folder',
    node: COMPARISON,
    filename: '/repo/packages/compiler/src/pythonChecker/checker.ts',
    expected: false
  },
  {
    name: 'captured wire contract keeps its emitted validation',
    node: COMPARISON,
    filename: '/repo/packages/runtime/src/schemas/capturedGraph.ts',
    expected: false
  },
  {
    name: 'other schemas still use language capabilities',
    node: COMPARISON,
    filename: '/repo/packages/runtime/src/schemas/displays.ts',
    expected: true
  },
  {
    name: 'language filename is not a folder',
    node: COMPARISON,
    filename: '/repo/packages/compiler/src/pythonTools.ts',
    expected: true
  },
  {
    name: 'table entry',
    node: {
      ...COMPARISON,
      parent: {
        type: 'ArrowFunctionExpression',
        parent: {type: 'VariableDeclarator', id: {type: 'Identifier', name: 'CHECKING_LANGUAGES'}}
      }
    },
    expected: false
  },
  {
    name: 'ordinary variable',
    node: {...COMPARISON, parent: {type: 'VariableDeclarator', id: {type: 'Identifier', name: 'ordinary'}}},
    expected: true
  },
  {
    name: 'test fixture',
    node: COMPARISON,
    filename: '/repo/packages/editor/src/source.fixture.ts',
    expected: false
  },
  {
    name: 'parser root has a null parent',
    node: {...COMPARISON, parent: {type: 'Program', parent: null}},
    expected: true
  }
];

/*
 * Tests.
 */

test.each(CASES)('$name', ({node, filename, expected}) => {
  expect(checkIsForbiddenLanguageComparison(node, filename ?? SOURCE_PATH)).toBe(expected);
});
