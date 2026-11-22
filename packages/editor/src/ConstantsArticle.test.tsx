import '#/index.css';
import type {SourceRecord} from '@typerionlabs/format/references';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {ConstantsArticle} from '#/ConstantsArticle.tsx';
import type {ConstantEntry} from '#/ConstantsArticle.tsx';

/*
 * Constants.
 */

const SOURCES: readonly SourceRecord[] = [
  {key: 'oeis', title: 'The On-Line Encyclopedia of Integer Sequences', authors: ['OEIS Foundation Inc.']},
  {key: 'codata', title: 'CODATA 2022', authors: ['NIST']}
];

const CONSTANTS: readonly ConstantEntry[] = [
  {
    name: 'GOLDEN_RATIO',
    value: '1.618033988749895',
    description: 'The golden ratio.',
    source: 'OEIS A001622',
    cites: 'codata'
  },
  {
    name: 'EULER_MASCHERONI_CONSTANT',
    value: '0.5772156649015329',
    description: 'The Euler constant.',
    source: 'OEIS A001620',
    cites: 'oeis'
  },
  {
    name: 'APERY_CONSTANT',
    value: '1.2020569031595942',
    description: 'ζ(3).',
    source: 'OEIS A002117',
    cites: 'codata'
  },
  {name: 'TAU', value: '6.283185307179586', description: 'A full turn.', source: 'definition'}
];

/*
 * Tests.
 */

test('the values cite their sources by number in the order they first cite them, and a source leads back', async () => {
  const screen = await render(
    <ConstantsArticle specifier="typerion:math/constants" constants={CONSTANTS} sources={SOURCES} />
  );

  await expect
    .element(screen.getByRole('group', {name: 'TypeScript source'}))
    .toHaveTextContent(
      "import {GOLDEN_RATIO, EULER_MASCHERONI_CONSTANT, APERY_CONSTANT, TAU} from 'typerion:math/constants';"
    );
  const constants = screen.getByRole('list', {name: 'Constants'}).getByRole('listitem');
  await expect.element(constants.nth(0).getByRole('link', {name: 'Source 1'})).toBeVisible();
  await expect.element(constants.nth(1).getByRole('link', {name: 'Source 2'})).toBeVisible();
  await expect.element(constants.nth(2).getByRole('link', {name: 'Source 1'})).toBeVisible();
  expect(constants.nth(3).getByRole('link').elements()).toHaveLength(0);
  expect((await axe.run(screen.container)).violations).toEqual([]);

  await screen.getByRole('button', {name: 'Back to where the text cites source 2'}).click();
  await expect.element(constants.nth(1).getByRole('link', {name: 'Source 2'})).toHaveFocus();
});

test('a value citing a source the set lacks fails loudly rather than drawing without it', async () => {
  await expect(
    render(
      <ConstantsArticle
        specifier="typerion:math/constants"
        constants={[{...CONSTANTS[0]!, cites: 'missing'}]}
        sources={SOURCES}
      />
    )
  ).rejects.toThrow('A constant cites "missing"');
});
