import {renderToString} from 'react-dom/server';
import {expect, test, vi} from 'vitest';

import {ArticleProse} from '#/ArticleProse.tsx';
import {TextProse} from '#/TextProse.tsx';
import type {PreparedTextTemplate} from '#/textTemplate.ts';

/*
 * Setup.
 */

vi.mock('markdown-it', () => {
  throw new Error('Prepared SSR loaded Markdown.');
});
vi.mock('katex', () => {
  throw new Error('Prepared SSR loaded KaTeX.');
});
vi.mock('mermaid', () => {
  throw new Error('Prepared SSR loaded Mermaid.');
});
vi.mock('@viz-js/viz', () => {
  throw new Error('Prepared SSR loaded Graphviz.');
});

/*
 * Tests.
 */

test('server-renders JSON-prepared prose and duplicate values with no browser globals or rendering engines', () => {
  expect(typeof document).toBe('undefined');
  const source = '## Results\n\n${next()} ${next()}';
  const recorded: PreparedTextTemplate = {
    source,
    expressions: ['next()', 'next()'],
    html: '<h2>Results</h2>\n<p><!--typerion-slot:0--> <!--typerion-slot:1--></p>\n',
    slots: [{value: {expression: 'next()', occurrence: 0}}, {value: {expression: 'next()', occurrence: 1}}],
    marks: [],
    notes: [],
    formulas: []
  };
  const prepared = JSON.parse(JSON.stringify(recorded)) as PreparedTextTemplate;
  const html = renderToString(
    <ArticleProse
      source={source}
      prepared={prepared}
      output={{expressions: ['next()', 'next()'], values: ['first', '<second>']}}
    />
  );
  expect(html).toContain('<h2>Results</h2>');
  expect(html).toMatch(/>first<\/data>.*>&lt;second&gt;<\/data>/);
});

test('server-renders readable escaped source before any parser or drawing engine is needed', () => {
  const html = renderToString(
    <TextProse source={'<img onerror="bad()">\n\n```mermaid\nflowchart LR\nA --> B\n```'} />
  );
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('&lt;img');
  expect(html).not.toContain('<img');
  expect(html).toContain('flowchart LR');
});
