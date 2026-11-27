import {expect, test} from 'vitest';

import {computeGatePlan} from '#/gatePlan.ts';

/*
 * Tests.
 */

test('a library change keeps native precision and its CLI and reader consumers without selecting unrelated engines', () => {
  const steps = computeGatePlan(['packages/library/src/constants.ts']);
  const names = steps.map(step => step.name);
  expect(names).toEqual(expect.arrayContaining(['test:library', 'test:check', 'test:run', 'test:local']));
  expect(names).not.toContain('test:runtime');
  expect(steps.find(step => step.name === 'e2e:guards')?.command).toContain('e2e/notebookImports.spec.ts');
  expect(steps.find(step => step.name === 'e2e:built')?.command).toContain('e2e/firstLoad.spec.ts');
});

test('a shared primitive selects editor consumers while palette changes also reach the runtime', () => {
  expect(computeGatePlan(['packages/ui/src/Button.tsx']).map(step => step.name)).toEqual(
    expect.arrayContaining(['test:ui', 'test:editor', 'e2e:dev'])
  );
  expect(computeGatePlan(['packages/ui/src/palette.ts']).map(step => step.name)).toContain('test:runtime');
});

for (const file of [
  'bun.lock',
  'packages/editor/package.json',
  'vite.config.ts',
  'tools/config/src/testAssets.ts',
  'apps/local/e2e/page.fixture.ts',
  'packages/new-package/src/entry.ts'
]) {
  test(`${file} fails closed to the complete matrix`, () => {
    const steps = computeGatePlan([file]);
    expect(steps.map(step => step.name)).toEqual(
      expect.arrayContaining(['test', 'e2e:dev', 'e2e:built', 'test:timing'])
    );
    const development = steps.find(step => step.name === 'e2e:dev');
    const built = steps.find(step => step.name === 'e2e:built');
    expect(development?.command).toContain('e2e');
    expect(built?.command).toContain('e2e:built');
    expect(development?.command).not.toContain('&&');
  });
}

test('a changed e2e spec runs twice without restricting its browser projects', () => {
  const step = computeGatePlan(['apps/local/e2e/editorPlace.spec.ts']).find(
    candidate => candidate.name === 'e2e:e2e/editorPlace.spec.ts'
  );
  expect(step?.command).toEqual(expect.arrayContaining(['e2e/editorPlace.spec.ts', '--repeat-each', '2']));
  expect(step?.command).not.toContain('--project');
});

test('a docs-only change still keeps the critical regression spine', () => {
  const steps = computeGatePlan(['docs/testing.md']);
  expect(steps.map(step => step.name)).toEqual([
    'check',
    'comment-fmt:check',
    'fallow:audit',
    'runtime:build',
    'test:local',
    'e2e:guards',
    'e2e:built'
  ]);
  expect(steps.find(step => step.name === 'e2e:guards')?.command).toEqual(
    expect.arrayContaining([
      'e2e/refusedStorage.spec.ts',
      'e2e/accessibility.spec.ts',
      'e2e/startupProgress.spec.ts'
    ])
  );
});
