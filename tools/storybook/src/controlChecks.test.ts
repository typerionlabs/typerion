import {expect, test} from 'vitest';

import {findControlFlips} from '#/controlChecks.ts';

/*
 * Tests.
 */

test('requires a finite controls policy so inferred props cannot escape the guard', () => {
  expect(() => findControlFlips({args: {}, argTypes: {}, parameters: {}})).toThrow('controls.include');
});

test('flips booleans, bounded numbers and enumerated values without changing the story args', () => {
  const args = {isDisabled: false, count: 4, size: 'sm'};
  const flips = findControlFlips({
    args,
    argTypes: {
      isDisabled: {control: 'boolean'},
      count: {control: {type: 'range', min: 1, max: 4, step: 1}},
      size: {control: 'radio', options: ['sm', 'md']}
    },
    parameters: {controls: {include: ['isDisabled', 'count', 'size']}}
  });
  expect(flips.map(({name, value}) => [name, value])).toEqual([
    ['isDisabled', true],
    ['count', 3],
    ['size', 'md']
  ]);
  expect(args).toEqual({isDisabled: false, count: 4, size: 'sm'});
});

test('rejects number controls without an in-range alternate', () => {
  expect(() =>
    findControlFlips({
      args: {count: 1},
      argTypes: {count: {name: 'count', control: {type: 'range', min: 1, max: 1, step: 1}}},
      parameters: {controls: {include: ['count']}}
    })
  ).toThrow(/count.*controls\.include/);
});

test('excludes hidden and conditional controls while retaining documented interaction effects', () => {
  expect(
    findControlFlips({
      args: {isPending: false, label: 'Run'},
      argTypes: {
        hidden: {table: {disable: true}},
        pendingLabel: {control: 'text', if: {arg: 'isPending'}},
        label: {control: 'text'}
      },
      parameters: {
        controls: {
          include: ['hidden', 'pendingLabel', 'label'],
          untested: {label: 'Appears when the menu opens.'}
        }
      }
    })
  ).toEqual([{name: 'label', value: 'Run changed', reason: 'Appears when the menu opens.'}]);
});

test.each(['onChange', 'ref', 'className', 'children'])('rejects meaningless %s controls', name => {
  expect(() =>
    findControlFlips({
      args: {[name]: {}},
      argTypes: {[name]: {control: 'object'}},
      parameters: {controls: {include: [name]}}
    })
  ).toThrow(/controls\.include.*table\.disable/);
});
