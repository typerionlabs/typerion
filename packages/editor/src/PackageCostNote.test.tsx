import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {PackageCostNote, readShownPackageCost} from '#/PackageCostNote.tsx';

/*
 * Constants.
 */

const THREE_PACKAGES = {packages: ['dplyr', 'ggplot2', 'tidyr'], bytes: 24_600_000};

/*
 * Tests.
 */

test('a download under 5 MB shows no note', async () => {
  const screen = await render(<PackageCostNote cost={{packages: ['glue'], bytes: 4_999_999}} />);

  expect(screen.container.textContent).toBe('');
});

test('one package adds its download, named in code', async () => {
  const screen = await render(<PackageCostNote cost={{packages: ['dplyr'], bytes: 7_200_000}} />);

  expect(screen.container.textContent).toBe('dplyr adds 7.2 MB the first time a reader runs this cell.');
  expect(screen.container.querySelector('code')?.textContent).toBe('dplyr');
});

test('three packages add theirs, in a list joined by "and"', async () => {
  const screen = await render(<PackageCostNote cost={THREE_PACKAGES} />);

  expect(screen.container.textContent).toBe(
    'dplyr, ggplot2 and tidyr add 25 MB the first time a reader runs this cell.'
  );
});

test('a cost shows only while editing a cell that still names every package that brought it', () => {
  expect(
    readShownPackageCost('edit', 'library(dplyr)\nlibrary(ggplot2)\ntidyr::gather', THREE_PACKAGES)
  ).toBe(THREE_PACKAGES);
  expect(readShownPackageCost('edit', 'library(dplyr)\nlibrary(tidyr)', THREE_PACKAGES)).toBeUndefined();
  expect(readShownPackageCost('edit', 'library(dplyr)', undefined)).toBeUndefined();
  expect(
    readShownPackageCost('read', 'library(dplyr)\nlibrary(ggplot2)\nlibrary(tidyr)', THREE_PACKAGES)
  ).toBeUndefined();
});
