import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {TextNotes} from '#/TextNotes.tsx';
import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Tests.
 */

test('renders only reachable notes with shared numbering and no body drawings', async () => {
  const source = 'Private body.\n\n```dot\ndigraph { a -> b }\n```\n\n[^detail]: Supporting detail [@paper].';
  const prepared = await renderTextTemplate(source);
  const screen = await render(
    <main>
      <h1>Notes</h1>
      <TextNotes
        source={source}
        prepared={prepared}
        marks={{notes: new Map([['detail', 3]]), citations: new Map([['paper', 2]])}}
      />
      <section id="source-2" aria-label="Sources">
        Source two
      </section>
    </main>
  );
  await expect.element(screen.getByText('Supporting detail', {exact: false})).toBeVisible();
  await expect.element(screen.getByRole('link', {name: 'Source 2'})).toBeVisible();
  expect(screen.container.querySelector('#note-3')).not.toBeNull();
  expect(screen.container.textContent).not.toContain('Private body');
  expect(screen.container.querySelector('.diagram')).toBeNull();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
