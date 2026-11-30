import {expect, test} from 'vitest';

import type {NotebookHistoryBundle} from '#/types/host.ts';
import {computeNotebookHistoryDigest} from '#/versionTransfer.ts';

/*
 * Constants.
 */

const BUNDLE: Omit<NotebookHistoryBundle, 'digest'> = {
  notebookId: 'notebook',
  version: 'draft-token',
  text: 'Current source',
  historyToken: 'history-token',
  versions: [
    {version: {id: '1', capturedAt: 100, reason: 'automatic'}, text: 'Original'},
    {
      version: {
        id: '2',
        capturedAt: 90,
        reason: 'revert',
        origin: 'opaque',
        displayLabel: '<name>',
        isOwnWork: false,
        revertedFrom: '1'
      },
      text: 'Restored'
    }
  ]
};

/*
 * Tests.
 */

test('digest ignores property insertion order and omitted optional fields', async () => {
  const digest = await computeNotebookHistoryDigest(BUNDLE);
  expect(digest).toMatch(/^[0-9a-f]{64}$/);
  expect(
    await computeNotebookHistoryDigest({
      ...BUNDLE,
      versions: BUNDLE.versions.map(({version, text}) => ({
        text,
        version: {
          revertedFrom: version.revertedFrom,
          isOwnWork: version.isOwnWork,
          displayLabel: version.displayLabel,
          origin: version.origin,
          reason: version.reason,
          capturedAt: version.capturedAt,
          id: version.id
        }
      }))
    })
  ).toBe(digest);
});

test('digest detects changed source, admission order, metadata and deletion fences', async () => {
  const digest = await computeNotebookHistoryDigest(BUNDLE);
  const second = BUNDLE.versions[1];
  const mutations = [
    {...BUNDLE, notebookId: 'another'},
    {...BUNDLE, version: 'another'},
    {...BUNDLE, text: 'Changed current source'},
    {...BUNDLE, historyToken: 'another'},
    {...BUNDLE, versions: BUNDLE.versions.toReversed()},
    {...BUNDLE, versions: [BUNDLE.versions[0]]},
    ...[
      {...second, text: 'Changed historical source'},
      {...second, version: {...second.version, displayLabel: 'Changed credit'}},
      {...second, version: {...second.version, isOwnWork: true}},
      {...second, version: {...second.version, revertedFrom: 'gone'}},
      {...second, version: {...second.version, capturedAt: 101}}
    ].map(entry => ({...BUNDLE, versions: [BUNDLE.versions[0], entry]}))
  ];
  for (const changed of mutations) {
    expect(await computeNotebookHistoryDigest(changed)).not.toBe(digest);
  }
});
