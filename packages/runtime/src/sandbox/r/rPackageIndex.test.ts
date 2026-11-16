import {describe, expect, test, vi} from 'vite-plus/test';

import {createRPackageChecker} from '#/sandbox/r/rPackageIndex.ts';

/*
 * Constants.
 */

const NAMES: ReadonlyMap<string, string> = new Map([
  ['glue', '1.8.1'],
  ['dplyr', '1.1.4']
]);

/*
 * Tests.
 */

describe('createRPackageChecker', () => {
  test("names the packages webR's index lacks, reading the index once", async () => {
    const readNames = vi.fn(async () => NAMES);
    const check = createRPackageChecker(readNames);

    expect(await check(['glue', 'arrow', 'dplyr'])).toEqual({outcome: 'checked', missing: ['arrow']});
    expect(await check(['torch'])).toEqual({outcome: 'checked', missing: ['torch']});
    expect(readNames).toHaveBeenCalledOnce();
  });

  test('answers unchecked while the index cannot be read, and reads again only after a while', async () => {
    const clock = {now: 0};
    const readNames = vi
      .fn<() => Promise<ReadonlyMap<string, string>>>()
      .mockRejectedValueOnce(new Error("webR's repository answered 503."))
      .mockResolvedValueOnce(new Map())
      .mockResolvedValue(NAMES);
    const check = createRPackageChecker(readNames, () => clock.now);

    expect(await check(['arrow'])).toEqual({outcome: 'unchecked'});
    expect(await check(['arrow'])).toEqual({outcome: 'unchecked'});
    expect(readNames).toHaveBeenCalledOnce();
    clock.now = 60_000;
    expect(await check(['arrow'])).toEqual({outcome: 'unchecked'});
    clock.now = 120_000;
    expect(await check(['arrow'])).toEqual({outcome: 'checked', missing: ['arrow']});
    expect(readNames).toHaveBeenCalledTimes(3);
  });
});
