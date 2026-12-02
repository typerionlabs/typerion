import type {BuildResult, BuiltNotebook} from '@typerionlabs/compiler';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook, TextCell} from '@typerionlabs/format';
import {computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import {checkRunBindings} from '@typerionlabs/runtime/schemas';
import {formatFileSize} from '@typerionlabs/ui/fileSize';
import {expect, test} from 'vitest';

import {
  MAX_READER_IMPORT_BYTES,
  MAX_READER_IMPORTED_NOTEBOOKS,
  NotebookReaderRefusal,
  prepareArticleText,
  prepareNotebookReader
} from '#/readerPreparation.ts';
import {fillTextTemplate} from '#/textTemplate.ts';
import type {ArticleCell} from '#/types/reader.ts';

/*
 * Types.
 */

type CompiledDependencies = NonNullable<BuiltNotebook['dependencies']>;

/*
 * Constants.
 */

const HASH = 'a'.repeat(64);

/** Each fixture notebook's entry, whose bytes count toward the bound beside its cell's. */
const ENTRY_JAVASCRIPT = 'export {};';

const READER = readNotebook(
  "```ts {#reader}\nimport {peak} from 'typerion:lab/stars';\nexport const twice = peak * 2;\n```\n"
);

/*
 * Tests.
 */

test("keeps out of a build what a reader never reads, so its text weighs less than the author's", async () => {
  const notebook = readNotebook(
    '<!-- cell intro -->\nPeaks [@missing, p. 2] at $x$, ${twice}.[^none][^n]\n\n[^n]: A note.\n\n```ts {#reader}\nexport const twice = 2;\n```\n\n```bibtex {.references}\n@misc{unused, title={Never cited}}\n```\n'
  );
  const source = await prepareNotebookReader({
    notebook,
    build: buildWith(
      owners(0, '', 'base'),
      new Map([
        ['intro', ENTRY_JAVASCRIPT],
        ['reader', 'export const twice = 2;']
      ])
    )
  });
  const authors = await prepareArticleText({
    cells: notebook.cells.map(cell => ({id: cell.name, cell})),
    references: notebook.references
  });
  const problems = Object.values(source.problems).flat();
  const referenceProblems = source.text.notebook.referenceProblems;
  const templates = Object.values(source.text.templates);

  expect(problems).toEqual([]);
  expect(referenceProblems).toEqual([]);
  expect(Object.keys(source.text.notebook).toSorted()).toEqual(['citations', 'marks', 'referenceProblems']);
  const marks = templates.flatMap(template => template.marks);
  const slots = templates.flatMap(template => template.slots);
  expect(templates.map(template => Object.keys(template).toSorted())).toEqual([
    ['html', 'marks', 'notes', 'slots', 'source']
  ]);
  expect(marks.length).toBeGreaterThan(0);
  expect(marks.map(mark => Object.keys(mark).toSorted())).toEqual(
    marks.map(() => ['id', 'kind', 'occurrence'])
  );
  expect(slots.flatMap(slot => ('citations' in slot ? slot.citations : []))).toEqual([
    {key: 'missing', locator: 'p. 2'}
  ]);
  expect(slots.flatMap(slot => ('formula' in slot ? [Object.keys(slot).toSorted()] : []))).toEqual([
    ['formula', 'isStale']
  ]);
  expect(Object.values(source.sources).map(Object.keys)).toEqual(
    Object.keys(source.sources).map(() => ['expressions'])
  );
  expect(serializedBytes(source.text)).toBeLessThan(serializedBytes(authors));
});

test("what an author can fix refuses as a NotebookReaderRefusal, and the host's own failure doesn't", async () => {
  const typeErrors = prepareNotebookReader({
    notebook: READER,
    build: {problems: [], built: undefined, lockAdditions: {}, packageFailures: []}
  });
  const tooMany = prepareNotebookReader({
    notebook: READER,
    build: buildWith(
      owners(MAX_READER_IMPORTED_NOTEBOOKS + 1, '```ts {#base}\nexport const peak = 1;\n```\n', 'base')
    )
  });
  // Each character below is two bytes in UTF-8, so only a count of bytes, not characters, passes the bound.
  const tooLarge = prepareNotebookReader({
    notebook: READER,
    build: buildWith(
      owners(
        1,
        '```ts {#base}\nexport const peak = 1;\n```\n',
        'base',
        `export const s = "${'é'.repeat(1_100_000)}";`
      )
    )
  });
  // The compiler capturing a cell its notebook lacks is the host's fault, not the author's.
  const malformed = prepareNotebookReader({
    notebook: READER,
    build: buildWith(owners(1, '```ts {#other}\nexport const peak = 1;\n```\n', 'base'))
  });
  // A CRAN pin is refused earlier by the notebook's lock, so a snapshot hash stands in for the entry named.
  const base = owners(1, '```ts {#base}\nexport const peak = 1;\n```\n', 'base');
  const unhashed = prepareNotebookReader({
    notebook: READER,
    build: buildWith({
      ...base,
      notebooks: base.notebooks.map(owner => ({...owner, snapshot: {...owner.snapshot, sha256: 'nope'}}))
    })
  });

  expect(formatFileSize(MAX_READER_IMPORT_BYTES)).toBe('2 MB');
  await expect(typeErrors).rejects.toBeInstanceOf(NotebookReaderRefusal);
  await expect(tooMany).rejects.toThrow(
    new NotebookReaderRefusal(
      'A published notebook can import at most 32 notebooks and 2 MB of their code. This one imports 33 notebooks.'
    )
  );
  await expect(tooLarge).rejects.toThrow(
    new NotebookReaderRefusal(
      'A published notebook can import at most 32 notebooks and 2 MB of their code. This one imports 2.2 MB.'
    )
  );
  await expect(malformed).rejects.not.toBeInstanceOf(NotebookReaderRefusal);
  await expect(unhashed).rejects.toThrow(
    'The build captured imports the runtime refuses: `notebooks.0.sha256`'
  );
});

test('a Graphviz diagram that won’t draw refuses the notebook in its editor’s words, and Mermaid is left to the editor', async () => {
  const prepare = (body: string) =>
    prepareNotebookReader({
      notebook: readNotebook(`<!-- cell notes -->\nSteps.\n\n${body}`),
      build: buildWith(owners(0, '', 'base'), new Map([['notes', ENTRY_JAVASCRIPT]]))
    });
  const brokenDot = '```dot\ndigraph {\n  a -> }\n```\n';

  await expect(prepare(brokenDot)).rejects.toThrow(
    new NotebookReaderRefusal(
      '`notes` has a diagram that won’t draw: Graphviz can’t read line 2 of this diagram.'
    )
  );
  await expect(prepare(`${brokenDot}\n${brokenDot}`)).rejects.toThrow(
    new NotebookReaderRefusal(
      '`notes` has a diagram that won’t draw: Graphviz can’t read line 2 of this diagram. One more diagram won’t draw either.'
    )
  );
  await expect(prepare('```dot\ndigraph { a -> b }\n```\n')).resolves.toBeDefined();
  await expect(prepare('```mermaid\nflowchart LR\n  a --> b -->\n```\n')).resolves.toBeDefined();
}, 30_000);

test('a notebook a cell of which has a type error is refused for readers, though its build holds every cell', async () => {
  const notebook = readNotebook(
    "```ts {#broken}\nexport const count: number = 'many';\n```\n\n```ts {#apart}\nexport const apart = 1;\n```\n"
  );
  const build: BuildResult = {
    problems: [
      {kind: 'cell', cell: 'broken', range: undefined, severity: 'error', code: 'ts2322', message: ''}
    ],
    built: {
      javascriptByCell: new Map([
        ['broken', "export const count = 'many';"],
        ['apart', 'export const apart = 1;']
      ]),
      moduleUrlByPackage: new Map(),
      definitionPositionsByCell: new Map(),
      valueExportsByCell: new Map()
    },
    lockAdditions: {},
    packageFailures: []
  };

  await expect(prepareNotebookReader({notebook, build})).rejects.toThrow(
    new NotebookReaderRefusal('The notebook has type errors. Fix them to run it.')
  );
});

test('a reader is shown no problem for an import nothing reads, which only the editor fades', async () => {
  const notebook = readNotebook(
    "```ts {#shared}\nexport const shared = 1;\n```\n\n```ts {#reader}\nimport {shared} from 'cell:shared';\nexport const reader = 2;\n```\n"
  );
  const build: BuildResult = {
    problems: [
      {
        kind: 'cell',
        cell: 'reader',
        range: {line: 1, column: 9, endLine: 1, endColumn: 15},
        severity: 'unused',
        code: 'ts6133',
        message: "'shared' is declared but its value is never read."
      }
    ],
    built: {
      javascriptByCell: new Map([
        ['shared', 'export const shared = 1;'],
        ['reader', 'export const reader = 2;']
      ]),
      moduleUrlByPackage: new Map(),
      definitionPositionsByCell: new Map(),
      valueExportsByCell: new Map()
    },
    lockAdditions: {},
    packageFailures: []
  };

  const source = await prepareNotebookReader({notebook, build});

  expect(source.problems).toEqual({});
});

test.each([
  {code: 'package-untyped', severity: 'warning'},
  {code: 'ty-invalid-assignment', severity: 'error'}
] as const)('a prepared build omits advisory $code problems before first paint', async problem => {
  const notebook = readNotebook('```ts {#value}\nexport const answer = 42;\n```\n');
  const build = {
    ...buildWith(owners(0, '', 'base'), new Map([['value', 'export const answer = 42;']])),
    problems: [
      {kind: 'cell' as const, cell: 'value', range: undefined, message: 'Author advice.', ...problem}
    ]
  };
  const source = await prepareNotebookReader({notebook, build});
  expect(Object.values(source.problems).flat()).toEqual([]);
});

test('real prose determines cross-cell note and citation order, including after reuse and reorder', async () => {
  const first = prose('first', 'First [@b] [^later].\n\n[^early]: Early cites [@note].', {name: 'opening'});
  const second = prose('second', 'Second [@a] [^early].\n\n[^later]: Later.', {name: 'closing'});
  const references = '@misc{a,title={A}}\n@misc{b,title={B}}\n@misc{note,title={Note}}';
  const forward = await prepareArticleText({cells: [first, second], references, idPrefix: 'book'});
  const reversed = await prepareArticleText({
    cells: [second, first],
    references,
    idPrefix: 'book',
    previous: forward.templates
  });

  expect(forward.notebook.citations.map(({number, source}) => [number, source.key])).toEqual([
    [1, 'b'],
    [2, 'note'],
    [3, 'a']
  ]);
  expect([...forward.notebook.marks.notes]).toEqual([
    ['later', 1],
    ['early', 2]
  ]);
  expect(reversed.notebook.citations.map(({number, source}) => [number, source.key])).toEqual([
    [1, 'a'],
    [2, 'b'],
    [3, 'note']
  ]);
  expect([...reversed.notebook.marks.notes]).toEqual([
    ['early', 1],
    ['later', 2]
  ]);
  expect(reversed.templates.get('first')).toBe(forward.templates.get('first'));
  expect(forward.notebook.marks.noteOwners?.get('later')).toEqual({
    anchorPrefix: 'second',
    definitionIndex: 0
  });
  const target = computeTextNoteReferenceId('first', 1, 1, 'book');
  expect(forward.notebook.marks.noteBacklinks?.get('later')).toEqual([
    {targetId: target, label: 'Back to note 1, reference 1'}
  ]);
  const html = [first, second]
    .map(({id}) => {
      const template = forward.templates.get(id);
      if (template === undefined) {
        throw new Error(`Missing prepared text for ${id}.`);
      }
      return fillTextTemplate(template, undefined, forward.notebook.marks, [], id);
    })
    .join('');
  expect(html).toContain(`id="${target}"`);
  expect(html).toContain(`href="#${target}"`);
});

test('hidden and code-only Markdown retain their citations and shared note definitions', async () => {
  const hidden = prose('hidden', '[@hidden] [^own]\n\n[^own]: Own.\n\n[^shared]: Shared.', {read: []});
  const codeOnly = prose('codeOnly', '[@codeOnly]', {read: ['code']});
  const visible = prose('visible', '[@visible] [^shared]');
  const result = await prepareArticleText({
    cells: [hidden, codeOnly, visible],
    references:
      '@misc{hidden,title={Hidden}}\n@misc{codeOnly,title={Code only}}\n@misc{visible,title={Visible}}'
  });

  expect(result.notebook.citations.map(({source}) => source.key)).toEqual(['hidden', 'codeOnly', 'visible']);
  expect([...result.notebook.marks.notes]).toEqual([
    ['own', 1],
    ['shared', 2]
  ]);
  expect(result.notebook.marks.noteOwners?.get('shared')).toEqual({
    anchorPrefix: 'hidden',
    definitionIndex: 1
  });
  expect(result.notebook.referenceProblems).toEqual([]);
  expect(result.notebook.cells.get('visible')?.problems).toEqual([]);
});

test('reuse requires both the stable cell ID and exact source, not the author name', async () => {
  const one = prose('one', 'Same source.');
  const two = prose('two', 'Original source.');
  const retired = prose('retired', 'Removed source.');
  const changedKind = prose('changedKind', '[@notProse]');
  const initial = await prepareArticleText({cells: [one, two, retired, changedKind], references: ''});
  const script: ArticleCell = {...changedKind, cell: {...changedKind.cell, language: 'ts'}};
  const next = await prepareArticleText({
    cells: [
      prose('one', one.cell.source, {name: 'renamed'}),
      prose('two', 'Original source.\n'),
      prose('newId', one.cell.source),
      script
    ],
    references: '',
    previous: initial.templates
  });

  expect([...next.templates.keys()]).toEqual(['one', 'two', 'newId']);
  expect(next.templates.get('one')).toBe(initial.templates.get('one'));
  expect(next.templates.get('two')).not.toBe(initial.templates.get('two'));
  expect(next.templates.get('two')?.source).toBe('Original source.\n');
  expect(next.templates.get('newId')).not.toBe(initial.templates.get('one'));
  expect(next.notebook.cells.has('changedKind')).toBe(false);
  expect(next.notebook.cells.has('retired')).toBe(false);
  expect(next.notebook.cells.get('two')?.source).toBe('Original source.\n');
});

test('reference changes recompute source-bound diagnostics without rerendering unchanged prose', async () => {
  const cell = prose('row', 'Line\n[@wanted] [^gone]');
  const references = '@misc{unused,title={Unused}}\n@misc{broken,year={2026}}';
  const initial = await prepareArticleText({cells: [cell], references});
  const resolved = await prepareArticleText({
    cells: [cell],
    references: '@misc{wanted,title={Now available}}',
    previous: initial.templates
  });

  expect(initial.notebook.cells.get('row')).toMatchObject({
    source: cell.cell.source,
    problems: [
      {code: 'missing-source', from: 7, to: 13, line: 2, column: 3},
      {code: 'missing-note', from: 15, to: 22, line: 2, column: 11}
    ]
  });
  expect(initial.notebook.referenceProblems).toMatchObject([
    {code: 'unused-source', from: 6, to: 12, line: 1, column: 7},
    {code: 'invalid-reference', from: 35, to: 41, line: 2, column: 7}
  ]);
  expect(resolved.templates.get('row')).toBe(initial.templates.get('row'));
  expect(resolved.notebook.citations[0]?.source).toMatchObject({key: 'wanted', title: 'Now available'});
  expect(resolved.notebook.cells.get('row')?.problems.map(problem => problem.code)).toEqual(['missing-note']);
  expect(resolved.notebook.referenceProblems).toEqual([]);
});

test('Node preparation renders real math and trusted slots without a DOM or live evaluation', async () => {
  expect(typeof window).toBe('undefined');
  expect(typeof document).toBe('undefined');
  const source =
    'Live ${(() => {throw new Error("must not run")})()} and $x^2$.\n\n```dot\ndigraph { a -> b }\n```';
  const result = await prepareArticleText({cells: [prose('ssr', source)], references: ''});
  const template = result.templates.get('ssr');
  if (template === undefined) {
    throw new Error('Missing SSR template.');
  }
  const html = fillTextTemplate(template, undefined, result.notebook.marks, [], 'ssr');
  expect(template.expressions).toEqual(['(() => {throw new Error("must not run")})()']);
  expect(template.formulas).toHaveLength(1);
  expect(template.formulas[0]?.html).toContain('katex');
  expect(template.slots.find(slot => 'diagram' in slot)).toMatchObject({diagram: {language: 'dot'}});
  expect(html).toContain('data-pending="true"');
  expect(html).toContain('Drawing diagram…');
  expect(typeof window).toBe('undefined');
  expect(typeof document).toBe('undefined');
});

test('new article preparation keeps a malformed formula readable without an editing-mode stale drawing', async () => {
  const initial = await prepareArticleText({cells: [prose('math', '$x$')], references: ''});
  const broken = await prepareArticleText({
    cells: [prose('math', '$\\frac{a$')],
    references: '',
    previous: initial.templates
  });
  const template = broken.templates.get('math');
  expect(template?.slots).toContainEqual({formulaError: '$\\frac{a$'});
  expect(template?.formulas).toEqual([null]);
});

test('a page that imports a notebook takes its Python and R cells, with the cells each one reads', async () => {
  const notebook = readNotebook(
    [
      "```ts {#reader}\nimport {peak} from 'typerion:lab/stars';\nexport const twice = peak * 2;\n```\n",
      '```py {#base}\nbase = 20\n__all__ = ["base"]\n```\n',
      '```py {#derived}\nfrom cell.base import base\ntotal = base + 1\n```\n',
      '```r {#plot}\nx <- cell.base::base\n```\n'
    ].join('\n')
  );
  const prepared = await prepareNotebookReader({
    notebook,
    build: buildWith(owners(1, '```ts {#base}\nexport const peak = 1;\n```\n', 'base'))
  });
  const {cells, imports} = prepared.program;

  expect(imports?.importsByCell).toMatchObject({base: [], derived: ['cell:base'], plot: ['cell:base']});
  expect(checkRunBindings(new Set(cells.map(cell => cell.name)), imports, undefined)).toBe(true);
});

test.each([
  {code: 'JavaScript', sized, kept: {module: expect.any(String), cell: {name: 'base'}}},
  {
    code: 'Python source',
    sized: sizedPython,
    kept: {
      module: expect.any(String),
      cell: {name: 'trend'},
      language: 'python',
      source: expect.stringMatching(/^#a+$/),
      imports: []
    }
  }
])(
  "imported $code is judged at the size it's shown: the largest that passes, and the smallest that refuses",
  async ({sized: size, kept}) => {
    const largest = prepareNotebookReader({notebook: READER, build: buildWith(size(2_050_000))});
    const smallest = prepareNotebookReader({notebook: READER, build: buildWith(size(2_050_001))});

    const prepared = await largest;
    // A stored build keeps what an imported cell runs from, so its page runs it as the editor did.
    expect(prepared.program.imports?.notebooks[0]?.cells).toEqual([kept]);
    await expect(smallest).rejects.toThrow(
      new NotebookReaderRefusal(
        'A published notebook can import at most 32 notebooks and 2 MB of their code. This one imports 2.1 MB.'
      )
    );
  }
);

/*
 * Helpers.
 */

function prose(id: string, source: string, fields: Partial<TextCell> = {}): ArticleCell {
  return {
    id,
    cell: {
      name: id,
      language: 'md',
      source,
      read: undefined,
      classes: [],
      attributes: [],
      shell: undefined,
      ...fields
    }
  };
}

function readNotebook(body: string): Notebook {
  const {notebook} = readNotebookFile(`---\ntyperion: 1\n---\n\n${body}`);
  if (notebook === undefined) {
    throw new Error('The fixture notebook must read.');
  }
  return notebook;
}

/** `count` imported notebooks, each holding `body`, with the cell `captured` captured as `javascript`. */
function owners(
  count: number,
  body: string,
  captured: string,
  javascript = ENTRY_JAVASCRIPT
): CompiledDependencies {
  const notebook = readNotebook(body);
  const notebooks = Array.from({length: count}, (_, index) => {
    const prefix = `typerion:_/${HASH}/lab/n${index}`;
    return {
      specifier: `typerion:lab/n${index}`,
      snapshot: {source: '', sha256: HASH, manifest: []},
      notebook,
      entryModule: `${prefix}/_exports`,
      moduleByCell: new Map([[captured, `${prefix}/${captured}`]]),
      imports: new Map(),
      moduleUrlByPackage: new Map()
    };
  });
  return {
    imports: new Map(),
    javascriptByModule: new Map(
      notebooks.flatMap(owner => [
        [owner.entryModule, ENTRY_JAVASCRIPT] as const,
        ...[...owner.moduleByCell.values()].map(module => [module, javascript] as const)
      ])
    ),
    valueExportsByModule: new Map(),
    notebooks
  };
}

function buildWith(
  dependencies: CompiledDependencies,
  javascriptByCell: ReadonlyMap<string, string> = new Map([['reader', 'export const twice = 2;']])
): BuildResult {
  return {
    problems: [],
    built: {
      javascriptByCell,
      moduleUrlByPackage: new Map(),
      definitionPositionsByCell: new Map(),
      valueExportsByCell: new Map(),
      dependencies
    },
    lockAdditions: {},
    packageFailures: []
  };
}

/** One imported notebook whose captured modules come to exactly `bytes`. */
function sized(bytes: number): CompiledDependencies {
  const comment = `//${'a'.repeat(bytes - ENTRY_JAVASCRIPT.length - 2)}`;
  return owners(1, '```ts {#base}\nexport const peak = 1;\n```\n', 'base', comment);
}

/** One imported notebook whose Python cell's source, with its entry, comes to exactly `bytes`. */
function sizedPython(bytes: number): CompiledDependencies {
  const source = `#${'a'.repeat(bytes - ENTRY_JAVASCRIPT.length - 1)}`;
  return owners(1, `\`\`\`py {#trend}\n${source}\n\`\`\`\n`, 'trend');
}

/** The bytes of `value` as a host writes it, each `Map` as its entries. */
function serializedBytes(value: unknown): number {
  const json = JSON.stringify(value, (_key, inner: unknown) => (inner instanceof Map ? [...inner] : inner));
  return new TextEncoder().encode(json).length;
}
