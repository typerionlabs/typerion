import type {CompileProblem} from '@typerionlabs/compiler';
import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import type {Lock} from '@typerionlabs/format';
import {expect, test, vi} from 'vitest';

import {computeCheckedLockUpdates, previewPackageVersion} from '#/checkedDependencies.ts';

/*
 * Tests.
 */

test('adds newly imported npm packages without replacing hand pins or retaining an obsolete Python closure', () => {
  const pin = {version: '1.0.0', sha256: undefined};
  const lock: Lock = {
    packages: {npm: {hand: pin}, pypi: {obsolete: pin}},
    resolved: {pypi: {obsolete: pin}},
    kept: {}
  };
  const outcome: CheckOutcome = {
    kind: 'checked',
    result: {
      problems: [],
      built: undefined,
      packageFailures: [],
      lockAdditions: {npm: {discovered: pin}},
      lockUpdates: {packages: {pypi: {}}, resolved: {pypi: {}}}
    }
  };
  expect(computeCheckedLockUpdates(lock, outcome)).toEqual({
    packages: {npm: {hand: pin, discovered: pin}, pypi: {}},
    resolved: {pypi: {}}
  });
});

test('a preview keeps the authored notebook unchanged and reports a new error even if the count stays the same', async () => {
  const notebook = readVersionNotebook();
  const check = vi
    .fn()
    .mockResolvedValueOnce(checked([cellError('existing')]))
    .mockResolvedValueOnce(checked([cellError('new error')]));
  const preview = await previewPackageVersion({check}, notebook, 'npm', 'example', '2.0.0');
  expect(preview).toMatchObject({kind: 'checked', brokenCells: ['answer']});
  expect(notebook.lock.packages.npm?.example?.version).toBe('1.0.0');
  expect(check.mock.calls[1]?.[0].lock.packages.npm.example).toEqual({version: '2.0.0', sha256: undefined});
});

test('existing errors do not count as regressions and checked closure replacements are preserved', async () => {
  const notebook = readVersionNotebook();
  const next = checked([cellError('existing')]);
  const check = vi
    .fn()
    .mockResolvedValueOnce(next)
    .mockResolvedValueOnce({
      ...next,
      kind: 'checked',
      result: {
        ...next.result,
        lockUpdates: {
          packages: {pypi: {root: {version: '2.0.0', sha256: 'new'}}},
          resolved: {pypi: {child: {version: '3.0.0', sha256: 'child'}}}
        }
      }
    });
  const preview = await previewPackageVersion({check}, notebook, 'pypi', 'root', '2.0.0');
  expect(preview).toMatchObject({
    kind: 'checked',
    brokenCells: [],
    notebook: {
      lock: {
        packages: {npm: notebook.lock.packages.npm, pypi: {root: {version: '2.0.0', sha256: 'new'}}},
        resolved: {pypi: {child: {version: '3.0.0', sha256: 'child'}}},
        kept: notebook.lock.kept
      }
    }
  });
});

test('a failed resolution refuses a preview instead of presenting a clean check', async () => {
  const success = checked([]);
  const check = vi
    .fn()
    .mockResolvedValueOnce(success)
    .mockResolvedValueOnce({
      ...success,
      result: {
        ...success.result,
        packageFailures: [{ecosystem: 'npm', name: 'example', reason: 'This version is unavailable.'}]
      }
    });
  await expect(
    previewPackageVersion({check}, readVersionNotebook(), 'npm', 'example', '2.0.0')
  ).resolves.toEqual({kind: 'unavailable', message: 'This version is unavailable.'});
});

test('an unanswered baseline stops before checking a candidate', async () => {
  const check = vi.fn().mockResolvedValue({kind: 'unanswered', message: 'The checker stopped.'});
  await expect(
    previewPackageVersion({check}, readVersionNotebook(), 'npm', 'example', '2.0.0')
  ).resolves.toEqual({
    kind: 'unavailable',
    message: 'Could not check the current notebook. The checker stopped.'
  });
  expect(check).toHaveBeenCalledTimes(1);
});

/*
 * Helpers.
 */

function readVersionNotebook() {
  const parsed = readNotebookFile(
    '---\ntyperion: 1\ntitle: Preview\n---\n\n```ts {#answer}\nexport const answer = 42;\n```\n\n```toml {.lock}\n[npm]\nexample = "1.0.0"\n```'
  );
  if (parsed.notebook === undefined) {
    throw new Error('The version fixture is not a notebook.');
  }
  return parsed.notebook;
}

function cellError(message: string): CompileProblem {
  return {kind: 'cell', cell: 'answer', severity: 'error', code: 'ts2322', message, range: undefined};
}

function checked(problems: readonly CompileProblem[]): Extract<CheckOutcome, {kind: 'checked'}> {
  return {
    kind: 'checked',
    result: {
      problems,
      built: {
        javascriptByCell: new Map(),
        moduleUrlByPackage: new Map(),
        definitionPositionsByCell: new Map(),
        valueExportsByCell: new Map()
      },
      packageFailures: [],
      lockAdditions: {}
    }
  };
}
