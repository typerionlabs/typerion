import {describe, expect, it} from 'vite-plus/test';

import {readRNamespaceCompletions} from '#/rNamespaceCompletions.ts';

/*
 * Constants.
 */

const SHARED = new Map<string, readonly string[]>([
  ['cell:fetch-users', ['users', 'count']],
  ['typerion:constants/math', ['GOLDEN_RATIO', 'TAU']]
]);

/*
 * Tests.
 */

describe('readRNamespaceCompletions', () => {
  it("lists what another cell shares after `cell.x::`, replacing what's typed", () => {
    const source = 'n <- nrow(cell.fetch_users::us';

    expect(readRNamespaceCompletions(source, source.length, readShared)).toMatchObject({
      from: source.length - 2,
      items: [
        {label: 'users', edit: {from: source.length - 2, to: source.length, insert: 'users'}},
        {label: 'count'}
      ]
    });
  });

  it('lists what another notebook shares after `typerion.<path>::` or `:::`', () => {
    const source = 'x <- typerion.constants.math:::';

    expect(
      readRNamespaceCompletions(source, source.length, readShared)?.items.map(item => item.label)
    ).toEqual(['GOLDEN_RATIO', 'TAU']);
  });

  it('offers nothing in a string or a comment, or for a namespace the check never found', () => {
    // The editor closes a string as it opens, so the cursor sits before its closing quote.
    const quoted = 'label <- "cell.fetch_users::"';

    expect(readRNamespaceCompletions(quoted, quoted.length - 1, readShared)).toBeUndefined();
    for (const source of ['# cell.fetch_users::', 'n <- cell.gone::']) {
      expect(readRNamespaceCompletions(source, source.length, readShared)).toBeUndefined();
    }
  });
});

/*
 * Helpers.
 */

function readShared(specifier: string): readonly string[] | undefined {
  return SHARED.get(specifier);
}
