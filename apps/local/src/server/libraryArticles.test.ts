import {LIBRARY_NODES} from '@typerionlabs/library';
import {expect, test} from 'vitest';

import {libraryArticles} from '#/server/libraryArticles.ts';

/*
 * Tests.
 */

test('every notebook the library lists reads as an article from its build, compiling nothing', async () => {
  const notebooks = LIBRARY_NODES.filter(node => node.kind === 'notebook');

  expect(notebooks.length).toBeGreaterThan(0);
  for (const node of notebooks) {
    const article = await libraryArticles.read(node.workspace, node.name);
    const reading = article?.kind === 'notebook' ? article.reading.kind : article?.kind;
    expect(reading, `${node.workspace}/${node.name}`).toBe('read');
  }
});
