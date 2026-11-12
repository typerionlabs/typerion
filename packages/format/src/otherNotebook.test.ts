import {expect, it} from 'vite-plus/test';

import {recognizeOtherNotebook} from '#/otherNotebook.ts';

/*
 * Constants.
 */

const JUPYTER_JSON = JSON.stringify({nbformat: 4, nbformat_minor: 5, metadata: {}, cells: []});

const MARIMO_PYTHON = [
  'import marimo',
  '',
  '__generated_with = "0.9.0"',
  'app = marimo.App(width="medium")',
  '',
  '@app.cell',
  'def _():',
  '    return',
  ''
].join('\n');

const MARIMO_MARKDOWN = ['---', 'title: Stars', 'marimo-version: 0.9.0', '---', '', '# Stars', ''].join('\n');

const TYPERION_NOTEBOOK = ['---', 'title: Stars', '---', '', '# Stars', ''].join('\n');

/*
 * Tests.
 */

it('recognizes a Jupyter notebook by its name, whatever its text', () => {
  expect(recognizeOtherNotebook('stars.IPYNB', 'not JSON')).toBe('jupyter');
});

it('recognizes a Jupyter notebook by its JSON, whatever its name', () => {
  expect(recognizeOtherNotebook('stars.json', `\n${JUPYTER_JSON}`)).toBe('jupyter');
});

it('recognizes a marimo notebook as Python by its import and its app', () => {
  expect(recognizeOtherNotebook('stars.py', MARIMO_PYTHON)).toBe('marimo');
});

it('recognizes a marimo notebook as Markdown by its version in the front matter', () => {
  expect(recognizeOtherNotebook('stars.md', MARIMO_MARKDOWN)).toBe('marimo');
});

it('leaves a Typerion notebook to be read as one', () => {
  expect(recognizeOtherNotebook('stars.typerion.md', TYPERION_NOTEBOOK)).toBeUndefined();
});

it('leaves a Python script that imports marimo but makes no app', () => {
  expect(recognizeOtherNotebook('stars.py', 'import marimo\n\nprint(marimo.__version__)\n')).toBeUndefined();
});
