import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Cell, Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';
import type {CellCompletion, LanguageCompletionItem} from '#/types/language.ts';
import type {PythonChecker} from '#/types/python.ts';

/*
 * Constants.
 */

const FIELDS = {read: undefined, classes: [], attributes: [], shell: undefined} as const;

/*
 * Tests.
 */

describe('native Python language features', () => {
  it('hovers private Unicode identifiers at authored UTF-16 offsets after astral text and CRLF', async () => {
    const checker = await readChecker();
    const source = 'prefix = "😀"; café = "Lisbon"\r\ncafé\r\n';
    const notebook = notebookOf([pythonCell('private', source)]);
    const from = source.lastIndexOf('café');
    const answer = checker.ask({feature: 'hover', notebook, cell: 'private', offset: from + 1});
    expect(answer.feature).toBe('hover');
    if (answer.feature !== 'hover' || answer.value === undefined) {
      throw new Error('Expected native hover without __all__.');
    }
    expect(answer.value).toMatchObject({from, to: from + 'café'.length});
    expect(answer.value.markdown).toContain('Lisbon');
  });

  it('replaces only the Unicode identifier prefix, preserving preceding astral text and CRLF', async () => {
    const checker = await readChecker();
    const source = 'prefix = "😀"\r\ncafé_value = 1\r\ncafé_';
    const result = complete(checker, notebookOf([pythonCell('private', source)]), 'private');
    const item = result.items.find(candidate => candidate.label === 'café_value');
    if (item === undefined) {
      throw new Error('Expected the private café_value completion.');
    }
    expect(result.from).toBe(source.lastIndexOf('café_'));
    expect(item.edit).toEqual({from: result.from, to: source.length, insert: 'café_value'});
    expect(source.slice(0, item.edit.from) + item.edit.insert).toBe(
      'prefix = "😀"\r\ncafé_value = 1\r\ncafé_value'
    );
    expect(result.items.map(candidate => candidate.sortText)).toEqual(
      result.items.map(candidate => candidate.sortText).toSorted()
    );
  });

  it('returns real builtin member insertions and resolves converted documentation after workspace disposal', async () => {
    const checker = await readChecker();
    const source = 'city = "Lisbon"\r\ncity.up';
    const notebook = notebookOf([pythonCell('private', source)]);
    const completions = complete(checker, notebook, 'private');
    const upper = completions.items.find(item => item.label === 'upper');
    if (upper === undefined) {
      throw new Error('Expected the native str.upper completion.');
    }
    expect(upper.kind).toBe(2);
    expect(upper.edit).toEqual({from: source.length - 2, to: source.length, insert: 'upper'});
    const resolved = resolve(checker, notebook, 'private', structuredClone(upper.item));
    expect(resolved.cellSource).toBe(source);
    expect(resolved.detail).toBe(upper.detail);
    expect(resolved.documentation).toBe(upper.item.documentation);
    expect(resolved.additionalEdits).toEqual([]);
  });

  it('uses real signature parameter labels and active parameter rather than placeholder spans', async () => {
    const checker = await readChecker();
    const source =
      'def area(width: float, height: float) -> float:\r\n    """Compute a rectangle area."""\r\n    return width * height\r\narea(2, ';
    const notebook = notebookOf([pythonCell('private', source)]);
    const answer = checker.ask({
      feature: 'signatureHelp',
      notebook,
      cell: 'private',
      offset: source.length,
      triggerCharacter: ','
    });
    if (answer.feature !== 'signatureHelp' || answer.value === undefined) {
      throw new Error('Expected a native private-function signature.');
    }
    const signature = answer.value.signatures[answer.value.activeSignature];
    if (signature === undefined) {
      throw new Error('Expected an active native signature.');
    }
    expect(signature.activeParameter).toBe(1);
    expect(signature.parameters.map(span => signature.label.slice(span.from, span.to))).toEqual([
      'width: float',
      'height: float'
    ]);
    expect(signature.documentation).toContain('Compute a rectangle area.');
    expect(signature.parameters.every(span => span.to > span.from)).toBe(true);
  });

  it('completes both builtin table selection modes without installed package sources', async () => {
    const checker = await readChecker();
    const source = 'from typerion.view import table\nrows = [{"city": "Lisbon"}]\ntable(rows, select="';
    const completions = complete(checker, notebookOf([pythonCell('private', source)]), 'private');
    for (const mode of ['one', 'many']) {
      expect(
        completions.items.some(item => item.edit.insert.includes(mode)),
        describeOffers(completions.items)
      ).toBe(true);
    }
  });

  it('completes the builtin table key keyword after a selection mode', async () => {
    const checker = await readChecker();
    const source =
      'from typerion.view import table\nrows = [{"city": "Lisbon"}]\ntable(rows, select="many", ke';
    const completions = complete(checker, notebookOf([pythonCell('private', source)]), 'private');
    const key = completions.items.find(item => /^key\s*=/.test(item.edit.insert));
    if (key === undefined) {
      throw new Error(`Expected the builtin table key keyword: ${describeOffers(completions.items)}`);
    }
    expect(key.edit).toMatchObject({from: source.lastIndexOf('ke'), to: source.length});
  });

  it('maps builtin table hover and native key parameters to their authored spans', async () => {
    const checker = await readChecker();
    const prefix = 'from typerion.view import table\nrows = [{"city": "Lisbon"}]\n';
    const source = `${prefix}table(rows, select="many", key="city")`;
    const hover = checker.ask({
      feature: 'hover',
      notebook: notebookOf([pythonCell('private', source)]),
      cell: 'private',
      offset: source.lastIndexOf('table') + 1
    });
    if (hover.feature !== 'hover' || hover.value === undefined) {
      throw new Error('Expected builtin table hover.');
    }
    expect(hover.value).toMatchObject({
      from: source.lastIndexOf('table'),
      to: source.lastIndexOf('table') + 'table'.length
    });

    const call = `${prefix}table(rows, select="many", `;
    const help = checker.ask({
      feature: 'signatureHelp',
      notebook: notebookOf([pythonCell('private', call)]),
      cell: 'private',
      offset: call.length,
      triggerCharacter: ','
    });
    if (help.feature !== 'signatureHelp' || help.value === undefined) {
      throw new Error('Expected builtin table signature help.');
    }
    expect(
      help.value.signatures.some(signature =>
        signature.parameters.some(parameter =>
          /^key\b/.test(signature.label.slice(parameter.from, parameter.to))
        )
      )
    ).toBe(true);
  });

  it('preserves selected-list element types through the builtin table overload', async () => {
    const checker = await readChecker();
    const prefix =
      'from typerion.view import table\n' +
      'rows: list[dict[str, str]] = [{"city": "Lisbon"}]\n' +
      'picked = table(rows, select="many")\n' +
      'city = picked[0]["city"]\n';
    const completions = complete(checker, notebookOf([pythonCell('private', `${prefix}city.up`)]), 'private');
    expect(
      completions.items.map(item => item.label),
      describeOffers(completions.items)
    ).toContain('upper');
  });

  it('invalidates documented plain completions on source, project, cell and package changes', async () => {
    const checker = await readChecker();
    const source =
      'def welcome(person: str) -> str:\n    """Welcome a named person."""\n    return person\nwel';
    const notebook = notebookOf([pythonCell('private', source)]);
    const packages = new Map([['helpers.pyi', 'value: str\n']]);
    const completion = complete(checker, notebook, 'private', packages).items.find(
      item => item.label === 'welcome'
    );
    if (completion === undefined) {
      throw new Error('Expected the native documented welcome completion.');
    }
    const plainItem = structuredClone(completion.item);
    expect(resolve(checker, notebook, 'private', plainItem, packages).documentation).toContain(
      'Welcome a named person.'
    );
    const changedSource = notebookOf([pythonCell('private', `${source}c`)]);
    expect(() => resolve(checker, changedSource, 'private', plainItem, packages)).toThrow();
    expect(() => resolve(checker, notebook, 'private', plainItem, packages)).toThrow();
    const newItem = complete(checker, notebook, 'private', packages).items.find(
      item => item.label === 'welcome'
    );
    if (newItem === undefined) {
      throw new Error('Expected a fresh completion.');
    }
    const withAnotherCell = notebookOf([...notebook.cells, pythonCell('another', 'value = 1')]);
    expect(() => resolve(checker, withAnotherCell, 'private', newItem.item, packages)).toThrow();
    const currentItem = complete(checker, notebook, 'private', packages).items.find(
      item => item.label === 'welcome'
    );
    if (currentItem === undefined) {
      throw new Error('Expected a current completion.');
    }
    expect(resolve(checker, notebook, 'private', currentItem.item, packages).documentation).toContain(
      'Welcome a named person.'
    );
    packages.set('helpers.pyi', 'value: int\n');
    expect(() => resolve(checker, notebook, 'private', currentItem.item, packages)).toThrow();
    expect(() => resolve(checker, notebookOf([]), 'private', currentItem.item, packages)).toThrow();
    expect(() =>
      resolve(checker, notebookOf([pythonCell('other', source)]), 'other', currentItem.item, packages)
    ).toThrow();
  });

  it('uses changed and removed installed stubs in real signature queries', async () => {
    const checker = await readChecker();
    const source = 'from captions import caption\ncaption(';
    const notebook = notebookOf([pythonCell('private', source)]);
    const packages = new Map([['captions.pyi', 'def caption(width: int) -> str: ...\n']]);
    const query = () => {
      const answer = checker.ask(
        {feature: 'signatureHelp', notebook, cell: 'private', offset: source.length, triggerCharacter: '('},
        packages
      );
      if (answer.feature !== 'signatureHelp') {
        throw new Error('Expected signature help.');
      }
      return answer.value;
    };
    expect(query()?.signatures[0]?.label).toContain('width: int');
    packages.set('captions.pyi', 'def caption(message: str, count: int) -> bool: ...\n');
    expect(query()?.signatures[0]?.label).toContain('message: str');
    packages.clear();
    expect(query()?.signatures[0]?.label ?? '').not.toContain('message: str');
  });

  it('completes only canonical public names while private names remain available in their authored cell', async () => {
    const checker = await readChecker();
    const producer = pythonCell('producer', 'public = 1\nprivate = 2\n__all__ = ["public"]\npri');
    const consumer = pythonCell('consumer', 'import cell.producer\ncell.producer.');
    const notebook = notebookOf([producer, consumer]);
    const labels = complete(checker, notebook, 'consumer').items.map(item => item.label);
    expect(labels).toContain('public');
    expect(labels).not.toContain('private');
    expect(complete(checker, notebook, 'producer').items.map(item => item.label)).toContain('private');
  });

  it.each([
    {name: 'hyphen', value: 'read-only', prefix: 'read-'},
    {name: 'space', value: 'read only', prefix: 'read '}
  ])('replaces the full native Literal string prefix containing a $name', async ({value, prefix}) => {
    const checker = await readChecker();
    const source =
      `from typing import Literal\n` +
      `def choose(mode: Literal[${JSON.stringify(value)}]) -> None: ...\n` +
      `choose("${prefix}`;
    const completions = complete(checker, notebookOf([pythonCell('private', source)]), 'private');
    const literal = completions.items.find(item => item.edit.insert.includes(value));
    if (literal === undefined) {
      throw new Error(`Native Literal prerequisite missing (${value}): ${describeOffers(completions.items)}`);
    }
    const includesOpeningQuote = /^["']/.test(literal.edit.insert);
    const from = source.lastIndexOf('"') + (includesOpeningQuote ? 0 : 1);

    expect(literal.edit).toMatchObject({from, to: source.length});
    expect(source.slice(0, literal.edit.from) + literal.edit.insert).toBe(
      source.slice(0, from) + literal.edit.insert
    );
  });

  it('excludes other-cell compiler-only autoimports while preserving local and canonical public completions', async () => {
    const checker = await readChecker();
    const producer = pythonCell(
      'producer',
      'secret_helper = 1\npublic_helper = 2\n__all__ = ["public_helper"]\nsecret_'
    );
    const local = complete(checker, notebookOf([producer]), 'producer');
    expect(
      local.items.map(item => item.label),
      describeOffers(local.items)
    ).toContain('secret_helper');
    const publicNotebook = notebookOf([
      producer,
      pythonCell('consumer', 'import cell.producer\ncell.producer.pub')
    ]);
    const publicMembers = complete(checker, publicNotebook, 'consumer');
    expect(
      publicMembers.items.map(item => item.label),
      describeOffers(publicMembers.items)
    ).toContain('public_helper');
    const publicAutoimportNotebook = notebookOf([producer, pythonCell('consumer', 'public_')]);
    const publicOffers = complete(checker, publicAutoimportNotebook, 'consumer');
    const publicImport = publicOffers.items.find(
      item => item.label === 'public_helper' && item.source === 'cell.producer'
    );
    if (publicImport === undefined) {
      throw new Error(`Expected a canonical public import: ${describeOffers(publicOffers.items)}`);
    }
    expect(
      resolve(checker, publicAutoimportNotebook, 'consumer', publicImport.item).additionalEdits.some(edit =>
        edit.insert.includes('cell.producer')
      )
    ).toBe(true);
    const notebook = notebookOf([
      pythonCell('producer', 'secret_helper = 1\n'),
      pythonCell('consumer', 'secret_')
    ]);
    const completions = complete(checker, notebook, 'consumer');
    if (!completions.items.some(item => item.label === 'secret_helper')) {
      console.info(`No native other-cell private offer: ${describeOffers(completions.items)}`);
    }
    const unsafe = completions.items.flatMap(item => {
      const {additionalEdits} = resolve(checker, notebook, 'consumer', item.item);
      const internalOwner = /^(?:_cell|_shared_types)(?:\.|$)/.test(item.source ?? '');
      const internalImport = additionalEdits.some(edit =>
        /\b(?:from|import)\s+(?:_cell|_shared_types)(?:\.|\b)/.test(edit.insert)
      );
      return internalOwner || internalImport
        ? [{label: item.label, source: item.source, additionalEdits}]
        : [];
    });

    expect(unsafe, describeOffers(completions.items)).toEqual([]);
  });

  it('does not advertise source-bound native autoimports as reusable after typing', async () => {
    const checker = await readChecker();
    const source = 'Pa';
    const notebook = notebookOf([pythonCell('private', source)]);
    const completions = complete(checker, notebook, 'private');
    const path = completions.items.find(item => item.label === 'Path' && item.source === 'pathlib');
    if (path === undefined) {
      throw new Error(`Native pathlib.Path prerequisite missing: ${describeOffers(completions.items)}`);
    }
    const original = resolve(checker, notebook, 'private', path.item);
    if (original.additionalEdits.length === 0) {
      throw new Error(
        `Native pathlib.Path has no converted import edits: ${describeOffers([path])}; ${JSON.stringify(original)}`
      );
    }
    expect(original.cellSource).toBe(source);
    expect(original.additionalEdits.some(edit => /\bpathlib\b/.test(edit.insert))).toBe(true);
    const changed = notebookOf([pythonCell('private', `${source}t`)]);
    expect(completions.isIncomplete).toBe(true);
    expect(() => resolve(checker, changed, 'private', structuredClone(path.item))).toThrow();
  });
});

describe('native Python diagnostics', () => {
  it('keeps Pint registry units and converted magnitudes typed without inferring its recursive facets', async () => {
    const checker = await readChecker();
    const sources = new Map([['pint/__init__.py', 'from .registry import UnitRegistry\n']]);
    const source = [
      'import pint',
      'units = pint.UnitRegistry()',
      'bottle = 2.0 * units.litre',
      'cups = bottle.to(units.cup).magnitude',
      'wrong = bottle.to(42)'
    ].join('\n');
    const cells = [pythonCell('units', source)];
    const problems = await checker.readProblems(cells, sources);
    expect(problems.map(problem => problem.code)).toEqual(['ty-invalid-argument-type']);
    const hover = checker.ask(
      {feature: 'hover', notebook: notebookOf(cells), cell: 'units', offset: source.indexOf('cups') + 1},
      sources
    );
    expect(hover.feature === 'hover' && hover.value?.markdown).toContain('float');
  });

  it('rewrites a real missing member using the canonical hyphenated owner and clears it when shared', async () => {
    const checker = await readChecker();
    const producer = pythonCell('fetch-users', 'helper = 1\n__all__ = []\n');
    const source = 'prefix = "😀"\r\nfrom cell.fetch_users import helper\r\n';
    const consumer = pythonCell('consumer', source);
    const problems = await checker.readProblems([producer, consumer]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      cell: 'consumer',
      severity: 'error',
      code: 'py-unshared',
      fixes: [{kind: 'share', cell: 'fetch-users', name: 'helper'}]
    });
    const span = problems[0]?.span;
    if (span === undefined) {
      throw new Error('Expected an authored native diagnostic span.');
    }
    expect(source.slice(span.from, span.to)).toBe('helper');
    expect(
      await checker.readProblems([{...producer, source: 'helper = 1\n__all__ = ["helper"]\n'}, consumer])
    ).toEqual([]);
  });

  it('distinguishes computed exports from a missing Python member and offers no share fix', async () => {
    const checker = await readChecker();
    const producer = pythonCell('producer', 'helper = 1\nnames = ["helper"]\n__all__ = names\n');
    const consumer = pythonCell('consumer', 'from cell.producer import helper\n');
    const problems = await checker.readProblems([producer, consumer]);
    const problem = problems.find(each => each.cell === 'consumer');
    expect(problem).toMatchObject({code: 'py-unshared', severity: 'error'});
    expect(problem?.fixes).toBeUndefined();
  });

  it('reports every type error and a missing cell, in ty words with the rule, but not untyped packages', async () => {
    const checker = await readChecker();
    const cells = [
      pythonCell('producer', 'from absent_package import shared\n__all__ = ["shared"]\n'),
      pythonCell(
        'consumer',
        'from cell.producer import shared\nfrom cell.unknown import missing\nfrom missing_package import value\nnumber: int = "wrong"\n'
      )
    ];
    expect(
      (await checker.readProblems(cells)).map(({cell, severity, message}) => ({cell, severity, message}))
    ).toEqual([
      {
        cell: 'consumer',
        severity: 'error',
        message: 'Cannot resolve imported module `cell.unknown` (unresolved-import)'
      },
      {
        cell: 'consumer',
        severity: 'error',
        message: 'Object of type `Literal["wrong"]` is not assignable to `int` (invalid-assignment)'
      }
    ]);
  });

  it("types Pyodide's `pyodide.http` as Pyodide writes it, and leaves the rest of Pyodide to the run", async () => {
    const checker = await readChecker();
    const source = [
      'import pyodide',
      'from pyodide.ffi import to_js',
      'from pyodide.http import AbortError, BodyUsedError, HttpStatusError, open_url, pyfetch, pyxhr',
      'async def read(url: str) -> int:',
      '    response = await pyfetch(url, method="GET")',
      '    copy = response.clone()',
      '    kind: str = copy.type',
      '    used: bool = copy.body_used',
      '    raw = await response.buffer()',
      "    await response.unpack_archive(extract_dir='data')",
      '    response.abort()',
      '    return await response.text()',
      "lines: int = open_url('data.csv').read()",
      "answer = pyxhr.get('data.csv', headers={'accept': 'text/csv'})",
      'code: int = answer.status_code',
      'failures = (AbortError, BodyUsedError, HttpStatusError)',
      'shown = to_js([1]), pyodide.ffi.to_js([1]), pyodide.code.run_js("1"), pyodide.__version__',
      ''
    ].join('\n');

    expect((await checker.readProblems([pythonCell('web', source)])).map(({message}) => message)).toEqual([
      'Return type does not match returned value: expected `int`, found `str` (invalid-return-type)',
      'Object of type `str` is not assignable to `int` (invalid-assignment)'
    ]);
  });

  it('leaves out imports that run without types, and keeps missing standard, Typerion and relative ones', async () => {
    const checker = await readChecker();
    const cells = [
      {...FIELDS, name: 'counts', source: 'export const count = 1;', language: 'ts'} as const,
      pythonCell(
        'consumer',
        [
          'import js',
          'import numpy as np',
          'from cell.counts import count',
          'from cell import counts',
          'import typerion.input',
          'from typerion import input',
          'import os.nowhere',
          'import typerion.inptu',
          'from .nearby import value',
          ''
        ].join('\n')
      )
    ];
    expect((await checker.readProblems(cells)).map(({message}) => message)).toEqual([
      'Cannot resolve imported module `os.nowhere` (unresolved-import)',
      'Cannot resolve imported module `typerion.inptu` (unresolved-import)',
      'Cannot resolve imported module `.nearby` (unresolved-import)'
    ]);
  });

  it('types chart from typerion.view, and flags it from typerion', async () => {
    const checker = await readChecker();
    const cells = [
      pythonCell(
        'figure',
        'from typerion.view import chart\nchart(object(), alt="Yields", zoom=True)\nchart(object(), pick="x", label="Picked").contains(2)\nchart(object(), pick="color", label="Weather").contains("wet")\nchart(object(), pick="xy").x.contains(2)\nchart(object(), zoom="yes")\nfrom typerion import chart as old\n'
      )
    ];
    expect(
      (await checker.readProblems(cells)).map(({message}) => message.replace(/`[^`]*`/g, '`…`'))
    ).toEqual([
      expect.stringMatching(/\(invalid-argument-type\)$/),
      'Module `…` has no member `…` (unresolved-import)'
    ]);
  });

  it('offers point-set rows on a Plotly chart pick', async () => {
    const checker = await readChecker();
    const source = 'from typerion.view import chart\npicked = chart(object(), pick="points")\npicked.ro';
    const completions = complete(checker, notebookOf([pythonCell('figure', source)]), 'figure');
    expect(
      completions.items.map(item => item.label),
      describeOffers(completions.items)
    ).toContain('rows');
  });

  it('types svg from typerion.view as taking markup text', async () => {
    const checker = await readChecker();
    const cells = [pythonCell('sketch', 'from typerion.view import svg\nsvg("<svg></svg>")\nsvg(3)\n')];
    expect((await checker.readProblems(cells)).map(({message}) => message)).toEqual([
      expect.stringMatching(/\(invalid-argument-type\)$/)
    ]);
  });

  it("types every typerion.input control as the PoC's examples call it, and flags a wrong option", async () => {
    const checker = await readChecker();
    const source = [
      'import typerion.input as ui',
      'from typerion.input import choice, slider',
      "amount = ui.slider(min=0, max=100, value=40, step=1, unit='%')",
      "is_filled = ui.toggle(value=True, label='Fill the gauge')",
      "ink = ui.choice(options=['blue', 'orange'], value='blue')",
      'seconds = ui.play(duration=6, loop=True)',
      "rolls = ui.button(label='Roll the die')",
      "rest_days = ui.multiselect(options=['Saturday', 'Sunday'], value=['Sunday'], label='Rest days')",
      "band = ui.slider(min=0, max=100, value=(20, 60), step=1, unit='%', label='Amount band')",
      "goal = ui.number(value=20, min=0, unit='%', label='Daily goal')",
      "notes = ui.text(value='', lines=3, placeholder='A caption', label='Notes')",
      "start = ui.date(value='2026-10-26', label='Week of')",
      "away = ui.date(value=('2026-10-27', '2026-10-28'), label='Away')",
      "reminder = ui.datetime(value='2026-10-29T09:00', label='Reminder')",
      "bar_color = ui.color(value='#4682b4', label='Bar color')",
      "coolest = slider(min=2500, max=7000, value=4000, step=100, unit='K', label='Stars up to')",
      "method = choice(options=['Transit'], value='Transit', label='Found by')",
      'low, high = band',
      'when = reminder.tzinfo',
      'first = start.isoformat()',
      "ui.toggle(value='yes')",
      ''
    ].join('\n');
    expect((await checker.readProblems([pythonCell('knobs', source)])).map(({message}) => message)).toEqual([
      expect.stringMatching(/\(no-matching-overload\)$|\(invalid-argument-type\)$/)
    ]);
  });

  it("leaves out a cell's own top-level await, which runs in an async body, and keeps one in a def", async () => {
    const checker = await readChecker();
    const source = [
      'import asyncio',
      'await asyncio.sleep(0)',
      'if True:',
      '    await asyncio.sleep(0)',
      'def wait():',
      '    await asyncio.sleep(0)',
      ''
    ].join('\n');
    const problems = await checker.readProblems([pythonCell('waits', source)]);
    expect(
      problems.map(({span}) =>
        span === undefined ? undefined : source.slice(0, span.from).split('\n').length
      )
    ).toEqual([6]);
  });

  it('does not invent a non-Python public module or choose between ambiguous canonical owners', async () => {
    const checker = await readChecker();
    const cells = [
      {...FIELDS, name: 'javascript-owner', source: 'const privateValue = 1', language: 'ts'} as const,
      pythonCell('fetch-users', 'helper = 1\n'),
      pythonCell('fetch_users', 'helper = 2\n'),
      pythonCell(
        'consumer',
        'from cell.javascript_owner import privateValue\nfrom cell.fetch_users import helper\n'
      )
    ];
    expect(await checker.readProblems(cells)).toEqual([]);
  });
});

/*
 * Helpers.
 */

/** @sideEffect Loads the real Python checker. */
async function readChecker(): Promise<PythonChecker> {
  return loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
}

function pythonCell(name: string, source: string): Cell {
  return {...FIELDS, name, source, language: 'py'};
}

function notebookOf(cells: readonly Cell[]): Notebook {
  const read = readNotebookFile('---\ntyperion: 1\n---\n');
  if (read.notebook === undefined) {
    throw new Error('Expected an empty notebook.');
  }
  return {...read.notebook, cells};
}

/** @sideEffect Queries real native completions. */
function complete(
  checker: PythonChecker,
  notebook: Notebook,
  cell: string,
  sources?: ReadonlyMap<string, string>
) {
  const source = notebook.cells.find(candidate => candidate.name === cell)?.source;
  if (source === undefined) {
    throw new Error(`Missing test cell ${cell}.`);
  }
  const answer = checker.ask(
    {feature: 'complete', notebook, cell, offset: source.length, triggerCharacter: undefined},
    sources
  );
  if (answer.feature !== 'complete' || answer.value === undefined) {
    throw new Error('Expected native completions.');
  }
  return answer.value;
}

function describeOffers(items: readonly CellCompletion[]): string {
  return JSON.stringify(items.map(({label, source, edit}) => ({label, source, edit})));
}

function resolve(
  checker: PythonChecker,
  notebook: Notebook,
  cell: string,
  item: LanguageCompletionItem,
  sources?: ReadonlyMap<string, string>
) {
  const answer = checker.ask({feature: 'resolveCompletion', notebook, cell, item}, sources);
  if (answer.feature !== 'resolveCompletion') {
    throw new Error('Expected a completion resolution.');
  }
  return answer.value;
}
