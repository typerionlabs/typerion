import {describe, expect, it} from 'vite-plus/test';

import {
  listTextExpressionSpans,
  listTextFormulas,
  listTextPlaceholders,
  parseTextCell,
  splitTextCell
} from '#/cells/textPlaceholders.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/**
 * A megabyte parses in milliseconds when linear. A quadratic or backtracking
 * regression takes minutes, so this catches blowups without failing under
 * shared CPU load.
 */
const CATASTROPHIC_MS = 3000;

/*
 * Tests.
 */

describe('listTextExpressionSpans', () => {
  it('keeps raw UTF16 and CRLF bounds through nested braces, a template literal and an empty value', () => {
    const prefix = '🧭\r\nValue ${';
    const expression = ['({label: "🛰", nested: {n: 1}, text: `first', '~~~text', 'last`}).nested.n'].join(
      '\r\n'
    );
    const source = `${prefix}${expression}} and \${}`;
    const emptyFrom = source.indexOf('${}') + '${'.length;

    expect(listTextExpressionSpans(source)).toEqual([
      {from: prefix.length, to: prefix.length + expression.length},
      {from: emptyFrom, to: emptyFrom}
    ]);
  });

  it.each([
    {name: 'empty unfinished value', source: '🧭 Value ${', expression: ''},
    {name: 'unfinished member', source: '🧭 Value ${cell.calc.per', expression: 'cell.calc.per'}
  ])('ends an $name at the real source end', ({source, expression}) => {
    expect(listTextExpressionSpans(source)).toEqual([
      {from: source.length - expression.length, to: source.length}
    ]);
  });

  it('keeps ordinary prose and unfinished openers in literal Markdown contexts out of query code', () => {
    const source = [
      'Ordinary prose mentions cell.calc.period.',
      'Code `${inline` and an escape \\${escaped.',
      '',
      '```ts',
      '${fenced',
      '```',
      '',
      '    ${indented',
      '',
      '[@paper, ${located}]',
      '',
      '[^n]: ${noted',
      '    ${continued'
    ].join('\n');

    expect(listTextExpressionSpans(source)).toEqual([]);
  });

  it.each([
    {name: 'an unfinished expression', unfinished: 'Open ${bad then '},
    {name: 'an unterminated string', unfinished: 'Open ${"unfinished then '},
    {name: 'an unfinished block comment', unfinished: 'Open ${/* unfinished then '},
    {name: 'an unfinished template', unfinished: 'Open ${`unfinished then '}
  ])('canonical ownership preserves complete values after $name', ({unfinished}) => {
    const before = '🧭 Before ';
    const template = '${`template ${cell.calc.period}`}';
    const leading = `${before}${template}.\r\n`;
    const source = leading + unfinished + '${cell.calc.period}';
    const completeFrom = leading.length + unfinished.length;

    expect(listTextPlaceholders(source)).toEqual([
      {
        expression: '`template ${cell.calc.period}`',
        from: before.length,
        to: before.length + template.length
      },
      {expression: 'cell.calc.period', from: completeFrom, to: source.length}
    ]);
    expect(listTextExpressionSpans(source)).toEqual([
      {from: before.length + '${'.length, to: before.length + template.length - '}'.length},
      {from: leading.length + 'Open ${'.length, to: completeFrom},
      {from: completeFrom + '${'.length, to: source.length - '}'.length}
    ]);
  });

  it.each([
    {name: 'inline code', region: '`literal ${hidden}`', inside: undefined},
    {name: 'inline math', region: '$x=${inside}$', inside: 'inside'}
  ])('canonical ownership caps unfinished prose at $name', ({region, inside}) => {
    const prefix = '🧭 Open ${bad +\n';
    const source = prefix + region + ' tail ${outside}';
    const expected = [{from: '🧭 Open ${'.length, to: prefix.length}];
    if (inside !== undefined) {
      const from = prefix.length + region.indexOf('${') + '${'.length;
      expected.push({from, to: from + inside.length});
    }
    const outsideFrom = source.lastIndexOf('${') + '${'.length;
    expected.push({from: outsideFrom, to: outsideFrom + 'outside'.length});

    expect(listTextExpressionSpans(source)).toEqual(expected);
    expect(listTextPlaceholders(source).map(value => value.expression)).toEqual(
      inside === undefined ? ['outside'] : [inside, 'outside']
    );
  });

  it.each([
    {
      name: 'an unfinished opener at the formula delimiter',
      source: '$x=${cell.calc.per$ then ${outside}',
      expression: 'outside'
    },
    {
      name: 'a backtick span after the formula',
      source: '$x=${bad + `literal ${cell.calc.period}`$ tail ${cell.calc.period}',
      expression: 'cell.calc.period'
    }
  ])('review ownership preserves the canonical math boundary before $name', ({source, expression}) => {
    const tail = source.lastIndexOf('${');
    expect(listTextPlaceholders(source)).toEqual([{expression, from: tail, to: source.length}]);
    expect(listTextExpressionSpans(source)).toEqual([
      {from: tail + '${'.length, to: source.length - '}'.length}
    ]);
  });

  it.each([
    {name: 'literal fence', block: '~~~text\n${hidden}\n~~~\n'},
    {name: 'static note', block: '[^n]: ${hidden}\n\n'}
  ])('stops an unfinished prose expression before a real $name', ({block}) => {
    const prefix = 'Open ${cell.calc.\n';
    const source = `${prefix}${block}After \${outside}`;
    const outsideFrom = source.lastIndexOf('${') + '${'.length;

    expect(listTextExpressionSpans(source)).toEqual([
      {from: 'Open ${'.length, to: prefix.length},
      {from: outsideFrom, to: outsideFrom + 'outside'.length}
    ]);
  });

  it.each([
    {name: 'inline math', delimiter: '$', source: '$x= ${cell.calc.per$ then ${outside}'},
    {name: 'display math', delimiter: '$$', source: '$$x=${cell.calc.per$$ then ${outside}'}
  ])('bounds an unfinished expression to its actual $name region', ({source, delimiter}) => {
    const from = source.indexOf('${') + '${'.length;
    const outsideFrom = source.lastIndexOf('${') + '${'.length;

    expect(listTextExpressionSpans(source)).toEqual([
      {from, to: source.indexOf(delimiter, from)},
      {from: outsideFrom, to: outsideFrom + 'outside'.length}
    ]);
  });

  it.each([
    {
      name: 'closed Mermaid fence',
      opening: '```mermaid\n',
      body: '${cell.calc.per\n',
      suffix: '```\nLiteral } then ${outside}',
      outside: 'outside'
    },
    {
      name: 'unfinished DOT fence at EOF',
      opening: '```dot\n',
      body: '${cell.calc.per',
      suffix: '',
      outside: undefined
    }
  ])('keeps unfinished diagram code inside the raw body of a $name', ({opening, body, suffix, outside}) => {
    const source = `${opening}${body}${suffix}`;
    const expected = [{from: opening.length + '${'.length, to: opening.length + body.length}];
    if (outside !== undefined) {
      const from = source.lastIndexOf('${') + '${'.length;
      expected.push({from, to: from + outside.length});
    }

    expect(listTextExpressionSpans(source)).toEqual(expected);
  });

  it('retains unfinished source as literal text in execution parsing after computing query spans', () => {
    const source = 'Live ${ready} then unfinished ${cell.calc.per';
    const readyFrom = 'Live '.length;
    const unfinishedFrom = source.lastIndexOf('${') + '${'.length;
    const ready = {expression: 'ready', from: readyFrom, to: readyFrom + '${ready}'.length};

    expect(listTextExpressionSpans(source)).toEqual([
      {from: readyFrom + '${'.length, to: readyFrom + '${ready'.length},
      {from: unfinishedFrom, to: source.length}
    ]);
    expect(parseTextCell(source)).toEqual({
      placeholders: [ready],
      segments: [{text: 'Live '}, {placeholder: ready}, {text: ' then unfinished ${cell.calc.per'}]
    });
  });
});

describe('listTextFormulas', () => {
  it('lists prose and note formulas, each note one placed in the cell by its offset', () => {
    const source = 'So $a$ [^n].\n\n[^n]: Where $$b$$.\n';
    const placed = listTextFormulas(source).map(({formula, offset, isInNote}) => ({
      tex: source.slice(offset + formula.texFrom, offset + formula.texTo),
      isInNote
    }));
    expect(placed).toEqual([
      {tex: 'a', isInNote: false},
      {tex: 'b', isInNote: true}
    ]);
  });
});

describe('listTextPlaceholders', () => {
  it('reads each live value in prose, a formula and a diagram, with a nested brace kept whole', () => {
    const markdown = [
      'The orbit takes ${period.toFixed({digits: 1}.digits)} days.',
      '',
      'So $T = ${period}$ and $$a^3 = ${axis}$$.',
      '',
      '```mermaid',
      'graph LR; A-->|${label}|B',
      '```'
    ].join('\n');
    expect(listTextPlaceholders(markdown).map(placeholder => placeholder.expression)).toEqual([
      'period.toFixed({digits: 1}.digits)',
      'period',
      'axis',
      'label'
    ]);
  });

  it('reads none in code, an escape, a note, a citation, or a `${` never closed', () => {
    const markdown = [
      '```ts',
      'const a = `${b}`;',
      '```',
      'Code `${c}`, an escape \\${d}, a citation [@key, ${e}], and ${f.',
      '',
      '[^note]: A note holds ${g} as text.'
    ].join('\n');
    expect(listTextPlaceholders(markdown)).toEqual([]);
  });

  it.each(['\n', '\r\n'])(
    'does not let a note definition inside tilde code consume trailing live prose (%j)',
    newline => {
      const source = ['🌙', '~~~text', '[^hidden]: ${insideMissing}', '~~~', 'Live ${outsideMissing}'].join(
        newline
      );
      const from = source.indexOf('${outsideMissing}');
      expect(listTextPlaceholders(source)).toEqual([
        {expression: 'outsideMissing', from, to: from + '${outsideMissing}'.length}
      ]);
    }
  );

  it.each([
    '    ${insideMissing}\n\nLive ${outsideMissing}',
    '\t${insideMissing}\n\nLive ${outsideMissing}',
    '~~~text\n${insideMissing}\n```\n${alsoInside}\n~~~\nLive ${outsideMissing}',
    '~~~text\n${insideMissing}\n~~~~\nLive ${outsideMissing}'
  ])('keeps literal block values out of the compiler while retaining following prose', source => {
    expect(listTextPlaceholders(source).map(placeholder => placeholder.expression)).toEqual([
      'outsideMissing'
    ]);
  });

  it('does not mistake indentation continuing a paragraph for an executable-code exclusion', () => {
    const source = 'A paragraph\n    Live ${stillProse}';
    expect(listTextPlaceholders(source).map(placeholder => placeholder.expression)).toEqual(['stillProse']);
  });

  it.each([
    {name: 'list paragraph', source: '- item\n\n    Live ${value}', expressions: ['value']},
    {
      name: 'list-indented code',
      source: '- item\n\n      ${insideMissing}\n\nLive ${outsideMissing}',
      expressions: ['outsideMissing']
    },
    {
      name: 'list fence',
      source: '- ~~~text\n  ${insideMissing}\n  ~~~\n\nLive ${outsideMissing}',
      expressions: ['outsideMissing']
    },
    {
      name: 'nested list fence',
      source: '- outer\n  - ~~~text\n    ${insideMissing}\n    ~~~\n\nLive ${outsideMissing}',
      expressions: ['outsideMissing']
    },
    {
      name: 'blockquote fence',
      source: '> ~~~text\n> ${insideMissing}\n> ~~~\n\nLive ${outsideMissing}',
      expressions: ['outsideMissing']
    },
    {
      name: 'quoted indented code',
      source: '>     ${insideMissing}\n>\nLive ${outsideMissing}',
      expressions: ['outsideMissing']
    },
    {
      name: 'note continuation',
      source:
        'See [^n].\n\n[^n]: Winning ${insideMissing}\n    Continued ${alsoInside}\n\nLive ${outsideMissing}',
      expressions: ['outsideMissing']
    }
  ])('respects Markdown container boundaries in $name', ({source, expressions}) => {
    const expected = expressions.map(expression => {
      const literal = `\${${expression}}`;
      const from = source.indexOf(literal);
      return {expression, from, to: from + literal.length};
    });
    expect(listTextPlaceholders(source)).toEqual(expected);
    expect(
      splitTextCell(source).flatMap(segment => ('placeholder' in segment ? [segment.placeholder] : []))
    ).toEqual(expected);
  });

  it.each(
    ['\n', '\r\n'].flatMap(newline =>
      ['Second ${outside}', '~~~js\n${literalMissing}\n~~~\n\nSecond ${outside}'].map(tail => ({
        newline,
        tail: tail.replaceAll('\n', newline)
      }))
    )
  )('keeps a fence-looking line inside a live expression ($newline, $tail)', ({newline, tail}) => {
    const expression = ['`first', '~~~text', 'last`'].join(newline);
    const source = `\${${expression}}${newline}${newline}${tail}`;
    const outsideFrom = source.indexOf('${outside}');
    expect(listTextPlaceholders(source)).toEqual([
      {expression, from: 0, to: expression.length + 3},
      {expression: 'outside', from: outsideFrom, to: outsideFrom + '${outside}'.length}
    ]);
  });

  it.each(['\n', '\r\n'])(
    'keeps a native literal fence after an unmatched inline-code opener (%j)',
    newline => {
      const source = [
        '`unclosed',
        '',
        '~~~text',
        '`',
        '${console.log("must stay literal")}',
        '~~~',
        '',
        'Live ${outside}'
      ].join(newline);
      const from = source.indexOf('${outside}');
      expect(listTextPlaceholders(source)).toEqual([
        {expression: 'outside', from, to: from + '${outside}'.length}
      ]);
    }
  );

  it.each(['~~~text', '```text'])(
    'keeps a note-local fence out of the following prose context (%s)',
    marker => {
      const source = ['[^n]: note', marker, '', 'Live ${outsideMissing}'].join('\n');
      const from = source.indexOf('${outsideMissing}');
      const expected = [{expression: 'outsideMissing', from, to: from + '${outsideMissing}'.length}];
      expect(listTextPlaceholders(source)).toEqual(expected);
      expect(
        splitTextCell(source).flatMap(segment => ('placeholder' in segment ? [segment.placeholder] : []))
      ).toEqual(expected);
    }
  );

  it('starts a fresh outer fence after a static note ends instead of reusing its local opener', () => {
    const source = [
      '[^n]: note',
      '~~~text',
      '',
      'Live ${beforeMissing}',
      '~~~',
      '${insideMissing}',
      '~~~',
      '',
      'Live ${afterMissing}'
    ].join('\n');
    expect(listTextPlaceholders(source).map(placeholder => placeholder.expression)).toEqual([
      'beforeMissing',
      'afterMissing'
    ]);
  });

  it.each(
    [
      {
        name: 'paragraph interruption',
        lines: ['🌙 ${before}', '[^n]: static ${hidden}', '~~~text', '', 'Live ${after}'],
        expressions: ['before', 'after'],
        notes: ['n']
      },
      {
        name: 'adjacent definitions with local fences',
        lines: [
          '[^a]: first ${hidden}',
          '~~~text',
          '[^b]: second ${alsoHidden}',
          '```text',
          '',
          'Live ${after}'
        ],
        expressions: ['after'],
        notes: ['a', 'b']
      },
      {
        name: 'root definition interrupting a quote',
        lines: ['> quoted paragraph', '[^n]: static ${hidden}', '~~~text', '', 'Live ${after}'],
        expressions: ['after'],
        notes: ['n']
      },
      {
        name: 'root definition interrupting a list',
        lines: ['- item', '[^n]: static ${hidden}', '~~~text', '', 'Live ${after}'],
        expressions: ['after'],
        notes: ['n']
      },
      {
        name: 'quoted label remaining inside its container',
        lines: ['> [^n]: not a root definition', '> ~~~text', '> ${hidden}', '> ~~~', '', 'Live ${after}'],
        expressions: ['after'],
        notes: []
      },
      {
        name: 'list label remaining inside its container',
        lines: ['- [^n]: not a root definition', '  ~~~text', '  ${hidden}', '  ~~~', '', 'Live ${after}'],
        expressions: ['after'],
        notes: []
      },
      {
        name: 'literal indented note-looking text',
        lines: ['    [^n]: literal', '    ~~~text', '    ${hidden}', '', 'Live ${after}'],
        expressions: ['after'],
        notes: []
      }
    ].flatMap(scenario => ['\n', '\r\n'].map(newline => ({...scenario, newline})))
  )('honors the shared static-note boundary in $name ($newline)', ({lines, expressions, notes, newline}) => {
    const source = lines.join(newline);
    const expected = expressions.map(expression => {
      const literal = `\${${expression}}`;
      const from = source.indexOf(literal);
      return {expression, from, to: from + literal.length};
    });
    const segments = splitTextCell(source);
    expect(listTextPlaceholders(source)).toEqual(expected);
    expect(segments.flatMap(segment => ('placeholder' in segment ? [segment.placeholder] : []))).toEqual(
      expected
    );
    expect(
      segments.flatMap(segment => ('noteDefinition' in segment ? [segment.noteDefinition.id] : []))
    ).toEqual(notes);
  });

  it.each(['\n', '\r\n'])('does not promote a note-looking line inside a live expression (%j)', newline => {
    const expression = ['`start', '[^n]: note', '~~~text', '', '~~~', '`'].join(newline);
    const source = `\${${expression}}${newline}Live \${outsideMissing}`;
    expect(listTextPlaceholders(source).map(placeholder => placeholder.expression)).toEqual([
      expression,
      'outsideMissing'
    ]);
    expect(splitTextCell(source).filter(segment => 'noteDefinition' in segment)).toEqual([]);
  });

  it.each(['\n', '\r\n'])(
    'does not commit a speculative reference title over a genuine note (%j)',
    newline => {
      const source = [
        '[ref]: /url',
        '    "${`',
        '[^n]: note',
        '~~~text',
        '',
        'Live ${outsideMissing}',
        '`} .'
      ].join(newline);
      const from = source.indexOf('${outsideMissing}');
      expect(listTextPlaceholders(source)).toEqual([
        {expression: 'outsideMissing', from, to: from + '${outsideMissing}'.length}
      ]);
      expect(
        splitTextCell(source).flatMap(segment =>
          'noteDefinition' in segment ? [segment.noteDefinition.id] : []
        )
      ).toEqual(['n']);
    }
  );

  it.each(['\n', '\r\n'])('keeps a live expression in an accepted native reference title (%j)', newline => {
    const expression = ['`start', '[^n]: still template text', '`'].join(newline);
    const source = `[ref]: /url${newline}    "\${${expression}}"${newline}Live \${outside}`;
    const from = source.indexOf('${outside}');
    const expressionFrom = source.indexOf('${');
    expect(listTextPlaceholders(source)).toEqual([
      {expression, from: expressionFrom, to: expressionFrom + expression.length + '${}'.length},
      {expression: 'outside', from, to: from + '${outside}'.length}
    ]);
    expect(splitTextCell(source).some(segment => 'noteDefinition' in segment)).toBe(false);
  });

  it.each(
    [
      {name: 'root fence', lines: ['~~~text', '${`', '~~~']},
      {name: 'quote fence', lines: ['> ~~~text', '> ${`', '> ~~~']},
      {name: 'list fence', lines: ['- ~~~text', '  ${`', '  ~~~']},
      {name: 'indented code after a native setext heading', lines: ['> heading', '> ===', '>     ${`']}
    ].flatMap(scenario => ['\n', '\r\n'].map(newline => ({...scenario, newline})))
  )(
    'does not let a literal expression opener hide a genuine note after $name ($newline)',
    ({lines, newline}) => {
      const source = [
        ...lines,
        '[^n]: genuine note',
        '~~~text',
        '',
        'Live ${before}',
        '~~~text',
        '${insideMissing}',
        '~~~',
        '',
        '`}',
        'Live ${after}'
      ].join(newline);
      const expected = ['before', 'after'].map(expression => {
        const literal = `\${${expression}}`;
        const from = source.indexOf(literal);
        return {expression, from, to: from + literal.length};
      });
      const segments = splitTextCell(source);
      expect(listTextPlaceholders(source)).toEqual(expected);
      expect(segments.flatMap(segment => ('placeholder' in segment ? [segment.placeholder] : []))).toEqual(
        expected
      );
      expect(
        segments.flatMap(segment => ('noteDefinition' in segment ? [segment.noteDefinition.id] : []))
      ).toEqual(['n']);
    }
  );

  it.each(['> ', '- '].flatMap(prefix => ['\n', '\r\n'].map(newline => ({prefix, newline}))))(
    'keeps a note-looking template-literal line inside its prose container ($prefix, $newline)',
    ({prefix, newline}) => {
      const expression = ['`start', '[^n]: not a note`'].join(newline);
      const source = `${prefix}\${${expression}}${newline}    Live \${outside}`;
      const from = source.indexOf('${outside}');
      const expected = [
        {expression, from: prefix.length, to: prefix.length + expression.length + '${}'.length},
        {expression: 'outside', from, to: from + '${outside}'.length}
      ];
      const segments = splitTextCell(source);
      expect(listTextPlaceholders(source)).toEqual(expected);
      expect(segments.flatMap(segment => ('placeholder' in segment ? [segment.placeholder] : []))).toEqual(
        expected
      );
      expect(segments.some(segment => 'noteDefinition' in segment)).toBe(false);
    }
  );

  it.each(['\n', '\r\n'])(
    'does not promote a header skipped by the shared inline-code reader (%j)',
    newline => {
      const source = ['`start', '[^n]: not a note', '~~~text', '', '~~~', 'end`', 'Live ${outside}'].join(
        newline
      );
      const from = source.indexOf('${outside}');
      expect(listTextPlaceholders(source)).toEqual([
        {expression: 'outside', from, to: from + '${outside}'.length}
      ]);
      expect(splitTextCell(source).some(segment => 'noteDefinition' in segment)).toBe(false);
    }
  );

  it.each(['\n', '\r\n'])('keeps a genuine lazy note ahead of a native setext underline (%j)', newline => {
    const source = ['> heading', '[^n]: genuine note', '> ===', '~~~text', '', 'Live ${outside}'].join(
      newline
    );
    const from = source.indexOf('${outside}');
    const segments = splitTextCell(source);
    expect(listTextPlaceholders(source)).toEqual([
      {expression: 'outside', from, to: from + '${outside}'.length}
    ]);
    expect(
      segments.flatMap(segment => ('noteDefinition' in segment ? [segment.noteDefinition.id] : []))
    ).toEqual(['n']);
  });

  it('reads a value in a link whose text looks like a citation', () => {
    expect(listTextPlaceholders('[@key, ${a}](https://example.com)').map(entry => entry.expression)).toEqual([
      'a'
    ]);
  });

  it.each([
    ['unclosed `${`', '${'.repeat(MEGABYTE / 2)],
    ['backtick runs of every length', '`a``b'.repeat(MEGABYTE / 5)],
    ['dollars that never close', '$a '.repeat(MEGABYTE / 3)],
    [
      'citations whose locators hold citations',
      `${'[@a, '.repeat(MEGABYTE / 12)}${';@b'.repeat(MEGABYTE / 6)}`
    ],
    ['citations that never close', '[@a, b '.repeat(MEGABYTE / 7)]
  ])('scans a megabyte of %s in linear time', {tags: ['@timing']}, (_, markdown) => {
    expect(computeMilliseconds(() => listTextPlaceholders(markdown))).toBeLessThan(CATASTROPHIC_MS);
  });

  it(
    'reuses false note probes after a long prefix inside one large live expression',
    {tags: ['@timing']},
    () => {
      const prefix = 'p'.repeat(MEGABYTE / 2);
      const line = '[^n]: still template text\n';
      const body = line.repeat(Math.floor((MEGABYTE - prefix.length) / line.length));
      const expression = `\`start\n${body}\``;
      const source = `${prefix}\${${expression}}\nLive \${outside}`;
      const from = source.indexOf('${outside}');
      let placeholders: unknown;
      expect(
        computeMilliseconds(() => {
          placeholders = listTextPlaceholders(source);
        })
      ).toBeLessThan(CATASTROPHIC_MS);
      expect(placeholders).toEqual([
        {expression, from: prefix.length, to: prefix.length + expression.length + '${}'.length},
        {expression: 'outside', from, to: from + '${outside}'.length}
      ]);
    }
  );
});

describe('splitTextCell', () => {
  it('shares exact live-value offsets and ordering with compilation across formulas and diagrams', () => {
    const source = '🌍 ${first} $x=${nested({a: 1})}$\n\n```dot\na[label="${last}"]\n```\n';
    const segments = splitTextCell(source);
    const values = segments.flatMap(segment => {
      if ('placeholder' in segment) {
        return [segment.placeholder];
      }
      if ('math' in segment || 'diagram' in segment) {
        const parts = 'math' in segment ? segment.math.parts : segment.diagram.parts;
        return parts.flatMap(part => (typeof part === 'string' ? [] : [part]));
      }
      return [];
    });
    expect(values).toEqual(listTextPlaceholders(source));
    expect(values.map(value => source.slice(value.from, value.to))).toEqual([
      '${first}',
      '${nested({a: 1})}',
      '${last}'
    ]);
    expect(
      segments.flatMap(segment =>
        'math' in segment ? [source.slice(segment.math.texFrom, segment.math.texTo)] : []
      )
    ).toEqual(['x=${nested({a: 1})}']);
    expect(
      segments.flatMap(segment =>
        'diagram' in segment ? [source.slice(segment.diagram.bodyFrom, segment.diagram.to)] : []
      )
    ).toEqual(['a[label="${last}"]\n```\n']);
  });

  it.each([
    {name: 'empty closed fence', body: '', closer: '```'},
    {name: 'closed fence at EOF', body: 'digraph {a[label="${value}"]}\n', closer: '```'},
    {name: 'open fence at EOF without a newline', body: 'digraph {a[label="${value}"]}', closer: ''},
    {name: 'open fence at EOF with a newline', body: 'digraph {a[label="${value}"]}\n', closer: ''},
    {name: 'longer closing fence', body: 'digraph {a[label="${value}"]}\n', closer: '````'},
    {name: 'short backticks inside the body', body: 'digraph {a[label="${value}"]}\n``\n', closer: '```'}
  ])('preserves exact native diagram body boundaries for $name', ({body, closer}) => {
    for (const newline of ['\n', '\r\n']) {
      const prefix = `🌙${newline}${newline}`;
      const opening = `\`\`\`dot${newline}`;
      const originalBody = body.replaceAll('\n', newline);
      const source = `${prefix}${opening}${originalBody}${closer}`;
      const diagrams = splitTextCell(source).flatMap(segment =>
        'diagram' in segment ? [segment.diagram] : []
      );
      expect(diagrams).toHaveLength(1);
      expect(diagrams[0]).toMatchObject({
        language: 'dot',
        from: prefix.length,
        to: source.length,
        bodyFrom: prefix.length + opening.length
      });
      expect(
        diagrams[0]?.parts.map(part => (typeof part === 'string' ? part : `\${${part.expression}}`)).join('')
      ).toBe(originalBody);
      expect(listTextPlaceholders(source)).toEqual(
        diagrams[0]?.parts.flatMap(part => (typeof part === 'string' ? [] : [part]))
      );
    }
  });

  it('keeps a native indented fence’s blank EOF line in the raw diagram body', () => {
    const source = '   ```dot\n   ';
    const diagrams = splitTextCell(source).flatMap(segment =>
      'diagram' in segment ? [segment.diagram] : []
    );
    expect(diagrams).toHaveLength(1);
    expect(diagrams[0]?.parts).toEqual(['   ']);
    expect(diagrams[0]?.bodyFrom).toBe('   ```dot\n'.length);
  });

  it('keeps code and escaped values literal while recognizing citations, notes and money', () => {
    const source =
      '`$x$ ${code}` \\${escaped} $5 and $10 [@paper, p. 2; @data] [^n]\n\n[^n]: A note ${literal} with $a$ and [@paper].\n';
    const segments = splitTextCell(source);
    expect(
      segments.flatMap(segment =>
        'citations' in segment
          ? segment.citations.map(citation => ({
              key: citation.key,
              locator: citation.locator,
              keyText: source.slice(citation.keyFrom, citation.keyTo)
            }))
          : []
      )
    ).toEqual([
      {key: 'paper', locator: 'p. 2', keyText: 'paper'},
      {key: 'data', locator: undefined, keyText: 'data'}
    ]);
    expect(segments.filter(segment => 'noteReference' in segment)).toMatchObject([
      {noteReference: 'n', from: source.indexOf('[^n]'), to: source.indexOf('[^n]') + 4}
    ]);
    const definitions = segments.flatMap(segment =>
      'noteDefinition' in segment ? [segment.noteDefinition] : []
    );
    expect(definitions).toMatchObject([{id: 'n', content: 'A note ${literal} with $a$ and [@paper].\n'}]);
    expect(definitions.map(note => source.slice(note.idFrom, note.idTo))).toEqual(['n']);
    expect(definitions.map(note => source.slice(note.contentFrom, note.to))).toEqual(
      definitions.map(note => note.content)
    );
    expect(listTextPlaceholders(source)).toEqual([]);
  });

  it('does not turn a linked citation or an inline note label into a definition', () => {
    const segments = splitTextCell('Text [^n]: value [@paper, ${live}](https://example.com)');
    expect(segments.some(segment => 'noteDefinition' in segment || 'citations' in segment)).toBe(false);
    expect(segments.filter(segment => 'placeholder' in segment)).toHaveLength(1);
  });

  it('uses canonical literal blocks without changing original UTF-16/CRLF positions or compiler ordering', () => {
    const code = '~~~text\r\n[@hidden] ${hidden}\r\n~~~\r\n';
    const source = `🌙\r\n${code}\r\n\${shown} [@shown]`;
    const segments = splitTextCell(source);
    const shownFrom = source.indexOf('${shown}');
    expect(segments[0]).toEqual({text: source.slice(0, shownFrom)});
    expect(segments.filter(segment => 'placeholder' in segment)).toEqual([
      {placeholder: {expression: 'shown', from: shownFrom, to: shownFrom + '${shown}'.length}}
    ]);
    expect(
      segments.flatMap(segment =>
        'citations' in segment ? segment.citations.map(citation => citation.key) : []
      )
    ).toEqual(['shown']);
    expect(listTextPlaceholders(source).map(placeholder => placeholder.expression)).toEqual(['shown']);
  });

  it('checks many native literal blocks with one forward cursor', {tags: ['@timing']}, () => {
    const block = '~~~text\n${literal}\n~~~\n\n';
    const source = block.repeat(Math.floor(MEGABYTE / block.length));
    let segments: unknown;
    expect(
      computeMilliseconds(() => {
        segments = splitTextCell(source);
      })
    ).toBeLessThan(CATASTROPHIC_MS);
    expect(segments).toEqual([{text: source}]);
  });

  it.each(['${'.repeat(MEGABYTE / 2), '$a '.repeat(MEGABYTE / 3), '[@a, b '.repeat(MEGABYTE / 7)])(
    'keeps rich-segment scanning linear on adversarial input',
    {tags: ['@timing']},
    source => {
      expect(computeMilliseconds(() => splitTextCell(source))).toBeLessThan(CATASTROPHIC_MS);
    }
  );
});

/*
 * Helpers.
 */

function computeMilliseconds(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
