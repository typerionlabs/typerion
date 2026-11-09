import {expect, it, vi} from 'vitest';

import {fillTextTemplate} from '#/textTemplate.ts';
import type {PreparedTextTemplate, TextRunOutput} from '#/textTemplate.ts';
import {projectTextValues} from '#/textValues.ts';

/*
 * Setup.
 */

vi.mock('markdown-it', () => {
  throw new Error('The prepared reader loaded Markdown.');
});
vi.mock('katex', () => {
  throw new Error('The prepared reader loaded KaTeX.');
});
vi.mock('mermaid', () => {
  throw new Error('The prepared reader loaded Mermaid.');
});
vi.mock('@viz-js/viz', () => {
  throw new Error('The prepared reader loaded Graphviz.');
});

/*
 * Tests.
 */

it('preserves the captured duplicate ordinals without borrowing another expression or inspecting source', () => {
  const values = projectTextValues({
    source: '${old} `${ignored}` ${next()} $x=${next()}$',
    expressions: ['old', 'next()', 'next()'],
    values: ['old result', 'first', 'second']
  });
  expect(values.get('next()')).toEqual(['first', 'second']);
  expect(values.get('old')).toEqual(['old result']);
  expect(values.get('ignored')).toBeUndefined();
  expect(values.get('newValue')).toBeUndefined();
});

it('keeps empty strings and missing ordered entries distinct after JSON transport', () => {
  const restored = JSON.parse(
    JSON.stringify({
      source: '${value} ${value} ${value}',
      expressions: ['value', 'value', 'value'],
      values: ['', 'second']
    })
  ) as TextRunOutput;
  expect(projectTextValues(restored).get('value')).toEqual(['', 'second', undefined]);
  expect(projectTextValues(undefined).size).toBe(0);
});

it('fills a matching JSON-prepared template while all rendering engines are unavailable', () => {
  const template = restoreTemplate();
  const html = fillTextTemplate(template, {
    source: template.source,
    expressions: ['fresh', 'value'],
    values: ['first', '<second>']
  });
  expect(html).toContain('>first</data>');
  expect(html).toContain('>&lt;second&gt;</data>');
  expect(html).not.toContain('<second>');
});

it('fills edited prepared prose from the old captured plan without loading a parser', () => {
  const html = fillTextTemplate(restoreTemplate(), {
    source: '${value}',
    expressions: ['value'],
    values: ['<old result>']
  });
  expect(html).toContain('data-pending="true">…</data>');
  expect(html).toContain('>&lt;old result&gt;</data>');
  expect(html).not.toContain('<old result>');
});

/*
 * Fixtures.
 */

function restoreTemplate(): PreparedTextTemplate {
  const recorded: PreparedTextTemplate = {
    source: '${fresh} ${value}',
    expressions: ['fresh', 'value'],
    html: '<p><!--typerion-slot:0--> <!--typerion-slot:1--></p>\n',
    slots: [{value: {expression: 'fresh', occurrence: 0}}, {value: {expression: 'value', occurrence: 0}}],
    marks: [],
    notes: [],
    formulas: []
  };
  return JSON.parse(JSON.stringify(recorded)) as PreparedTextTemplate;
}
