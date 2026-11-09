import '#/index.css';
import type {SourceRecord} from '@typerionlabs/format/references';
import axe from 'axe-core';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {SourceList} from '#/SourceList.tsx';

/*
 * Constants.
 */

const PAPER: SourceRecord = {
  key: 'paper',
  authors: ['Milo Example'],
  title: 'A measured result',
  year: '2026',
  venue: 'Open observations',
  doi: '10.1000/example',
  licence: 'CC BY 4.0',
  note: 'Use the corrected table in the appendix.'
};

/*
 * Tests.
 */

test('keeps supplied numbering and focus targets, and returns to cited text without navigation', async () => {
  const onBackToCitation = vi.fn(() => {
    document.getElementById('cited-text')!.focus();
  });
  const screen = await render(
    <main>
      <h1>Observations</h1>
      <p id="cited-text" tabIndex={-1}>
        The measured result cites source 7.
      </p>
      <SourceList
        citations={[{number: 7, source: PAPER}]}
        idPrefix="notebook"
        onBackToCitation={onBackToCitation}
      />
    </main>
  );
  const target = screen.container.querySelector<HTMLLIElement>('#notebook-source-7')!;
  expect(target.value).toBe(7);
  expect(target.tabIndex).toBe(-1);
  target.focus();
  expect(document.activeElement).toBe(target);
  await expect
    .element(screen.getByRole('link', {name: 'A measured result.'}))
    .toHaveAttribute('href', 'https://doi.org/10.1000/example');
  expect(target.textContent).toContain('Milo Example');
  expect(target.textContent).toContain('CC BY 4.0');
  expect(target.textContent).toContain(PAPER.note);
  const previousUrl = window.location.href;
  const previousHistoryLength = window.history.length;
  const back = screen.getByRole('button', {name: 'Back to where the text cites source 7'});
  back.element().focus();
  await userEvent.keyboard('{Enter}');
  expect(onBackToCitation).toHaveBeenCalledExactlyOnceWith(7);
  expect(document.activeElement?.id).toBe('cited-text');
  expect(window.location.href).toBe(previousUrl);
  expect(window.history.length).toBe(previousHistoryLength);
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test.each([
  'javascript:alert(1)',
  ' JaVaScRiPt:alert(1)',
  'file:///private/document',
  'data:text/html,<script>alert(1)</script>',
  'https://example.com/\nunsafe'
])('leaves an unsafe title URL as readable text: %s', async url => {
  const screen = await render(
    <SourceList
      citations={[{number: 1, source: {...PAPER, url, title: '<img src=x onerror=alert(1)>'}}]}
      onBackToCitation={vi.fn()}
    />
  );
  expect(screen.container.querySelector('a')).toBeNull();
  expect(screen.container.querySelector('img')).toBeNull();
  expect(screen.container.textContent).toContain('<img src=x onerror=alert(1)>');
});

test('checks the assembled DOI destination and preserves ordinary URL precedence', async () => {
  const screen = await render(
    <SourceList
      citations={[
        {number: 2, source: {...PAPER, key: 'bad-doi', doi: '10.1000/\runsafe'}},
        {number: 5, source: {...PAPER, key: 'url', url: 'https://example.com/paper'}}
      ]}
      onBackToCitation={vi.fn()}
    />
  );
  expect(screen.container.querySelectorAll('a')).toHaveLength(1);
  expect(screen.container.querySelector('a')?.getAttribute('href')).toBe('https://example.com/paper');
  expect([...screen.container.querySelectorAll('li')].map(item => item.value)).toEqual([2, 5]);
});

test('omits an empty sources section', async () => {
  const screen = await render(<SourceList citations={[]} onBackToCitation={vi.fn()} />);
  expect(screen.container.querySelector('section')).toBeNull();
});
