import {describe, expect, it} from 'vite-plus/test';

import {createCompileTools, readCompilers} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import type {FakeResponse} from '#/fakeFetch.fixture.ts';
import type {TypeScriptChecker} from '#/types/compile.ts';

/*
 * Constants.
 */

const UNUSED_CHECKER: TypeScriptChecker = {
  startSession: () => {
    throw new Error('Expected no TypeScript session.');
  }
};

const LIB_RESPONSES = {
  'HEAD https://esm.sh/lib?target=es2022': {headers: {'x-esm-path': '/lib@2.0.0/es2022/lib.mjs'}},
  'HEAD https://esm.sh/lib@1.0.0?target=es2022': {}
};

/*
 * Tests.
 */

describe('readTypeAcquisition', () => {
  it('starts over when the lock moves a version already acquired, so two versions never meet', async () => {
    const {readTypeAcquisition} = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch(LIB_RESPONSES))
    );
    const unlocked = readTypeAcquisition(new Map(), []);
    await unlocked.acquire(['lib']);

    const locked = readTypeAcquisition(new Map([['lib', '1.0.0']]), []);
    await locked.acquire(['lib']);

    expect(unlocked.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@2.0.0?target=es2022');
    expect(locked.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@1.0.0?target=es2022');
  });

  it("gives a notebook without a lock the newest version, after another notebook's lock pinned one", async () => {
    const {readTypeAcquisition} = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch(LIB_RESPONSES))
    );
    await readTypeAcquisition(new Map([['lib', '1.0.0']]), []).acquire(['lib']);

    const unlocked = readTypeAcquisition(new Map(), []);
    await unlocked.acquire(['lib']);

    expect(unlocked.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@2.0.0?target=es2022');
  });

  it('starts over for a notebook that writes a package a full acquisition lacks, and only then', async () => {
    const names = Array.from({length: 9}, (_, index) => `big${index}`);
    const {readTypeAcquisition} = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch(computeLargePackages(names)))
    );
    const full = readTypeAcquisition(new Map(), names);
    await full.acquire(names);

    expect(readTypeAcquisition(new Map(), names)).toBe(full);
    expect(readTypeAcquisition(new Map(), ['other'])).not.toBe(full);
  });

  it('keeps what it acquired while the lock agrees', async () => {
    const {readTypeAcquisition} = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch(LIB_RESPONSES))
    );
    const first = readTypeAcquisition(new Map(), []);
    await first.acquire(['lib']);

    expect(readTypeAcquisition(new Map([['lib', '2.0.0']]), [])).toBe(first);
  });
});

/*
 * Helpers.
 */

/** Packages whose one declaration file is nearly as large as a file may be, so nine pass all ceilings. */
function computeLargePackages(names: readonly string[]): Record<string, FakeResponse> {
  const text = 'x'.repeat(7_900_000);
  return Object.fromEntries(
    names.flatMap(name => [
      [
        `HEAD https://esm.sh/${name}?target=es2022`,
        {
          headers: {
            'x-esm-path': `/${name}@1.0.0/es2022/${name}.mjs`,
            'x-typescript-types': `https://esm.sh/${name}@1.0.0/index.d.ts`
          }
        }
      ],
      [`GET https://esm.sh/${name}@1.0.0/index.d.ts`, {text}]
    ])
  );
}
