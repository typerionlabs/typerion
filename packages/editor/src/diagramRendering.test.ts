import {describe, expect, it} from 'vitest';

import {MAX_DIAGRAM_SOURCE_LENGTH} from '#/diagramLimits.ts';
import {checkDiagram, drawDiagram} from '#/diagramRendering.ts';
import {renderTextTemplate} from '#/textRendering.ts';
import {fillTextTemplate, listTemplateDiagrams} from '#/textTemplate.ts';

/*
 * Tests.
 */

describe('real diagram drawing', () => {
  it.each([
    ['mermaid', 'flowchart LR\nA["Start"] --> B["Finish"]'],
    ['dot', 'digraph { a[label="Start"]; a -> b[label="Finish"] }']
  ] as const)(
    'draws %s through its actual engine into an isolated, accessible image',
    async (language, source) => {
      const drawing = await drawDiagram({language, source}, 'light');
      expect('svg' in drawing).toBe(true);
      if (!('svg' in drawing)) {
        throw new Error(drawing.problem);
      }
      expect(drawing.svg).toContain('<svg');
      expect(drawing.svg).toContain('Start');
      const template = await renderTextTemplate(`\`\`\`${language}\n${source}\n\`\`\``);
      const html = fillTextTemplate(template, undefined, undefined, [{drawing, isStale: false}]);
      expect(html).toContain('<img alt="Diagram" src="data:image/svg+xml,');
      expect(html).not.toContain('<svg');
    },
    30_000
  );

  it.each([
    ['mermaid', 'flowchart LR\nA[broken'],
    ['dot', 'digraph { a -> }']
  ] as const)(
    'returns a readable failure for invalid %s, not blank markup',
    async (language, source) => {
      const drawing = await drawDiagram({language, source}, 'light');
      expect(drawing).toEqual({problem: expect.any(String)});
    },
    30_000
  );

  it('refuses otherwise valid diagrams only beyond the source bound', async () => {
    const source = 'flowchart LR\nA --> B\n%%'.padEnd(MAX_DIAGRAM_SOURCE_LENGTH, 'x');
    expect(await drawDiagram({language: 'mermaid', source}, 'light')).toHaveProperty('svg');
    expect(await drawDiagram({language: 'mermaid', source: source + 'x'}, 'light')).toEqual({
      problem: expect.any(String)
    });
  });

  it.each([
    ['bare graph syntax', 'digraph { ${value} }', 'a -> b'],
    ['an HTML label', 'digraph { a[label=<${value}>] }', '<B>changed</B>'],
    ['an HTML attribute', 'digraph { a[label=<<FONT COLOR="${value}">Text</FONT>>] }', 'red'],
    ['a URL attribute', 'digraph { a[URL="${value}"] }', 'https://example.test/'],
    ['a class attribute', 'digraph { a[class="${value}"] }', 'changed'],
    ['a node identifier', 'digraph { "${value}" }', 'changed']
  ])('refuses a live value in %s before it can become DOT instructions', async (_, body, value) => {
    const source = `\`\`\`dot\n${body}\n\`\`\``;
    const template = await renderTextTemplate(source);
    const diagrams = listTemplateDiagrams(template, {
      expressions: template.expressions,
      values: template.expressions.map(() => value)
    });
    expect(diagrams).toHaveLength(1);
    const drawing = await drawDiagram(diagrams[0]!, 'light');
    expect(drawing).toEqual({problem: expect.stringMatching(/quoted.*label/i)});
    const html = fillTextTemplate(template, undefined, undefined, [{drawing, isStale: false}]);
    expect(html).toContain('role="status"');
    expect(html).not.toContain('<img');
  });

  it('keeps live values literal in all four quoted DOT text-label attributes', async () => {
    const value = 'a -> b; "quoted" <B>literal</B>';
    const source =
      '```dot\ndigraph { graph[label="${value}"]; a[xlabel="${value}"]; a -> b[headlabel="${value}", taillabel="${value}"]; }\n```';
    const template = await renderTextTemplate(source);
    const [diagram] = listTemplateDiagrams(template, {
      expressions: template.expressions,
      values: template.expressions.map(() => value)
    });
    if (diagram === undefined) {
      throw new Error('The authored DOT fence must produce a diagram.');
    }
    const drawing = await drawDiagram(diagram, 'light');
    if (!('svg' in drawing)) {
      throw new Error(drawing.problem);
    }
    const svg = new DOMParser().parseFromString(drawing.svg, 'image/svg+xml');
    expect(svg.querySelectorAll('g.edge')).toHaveLength(1);
    const labels = [...svg.querySelectorAll('text')].map(label => label.textContent);
    expect(labels.filter(label => label === value)).toHaveLength(4);
  });

  it.each([
    'flowchart TB\nsubgraph outer\nA --> B\n${value}\nend',
    'flowchart TB\nA["${value}"] --> B["Finish"]',
    'flowchart TB\nA["direction ${value}"] --> B["Finish"]'
  ])(
    'refuses live Mermaid directions, including a quoted line the native lexer would consume: %s',
    async body => {
      const value = body.includes('direction ${value}') ? 'RL' : 'direction RL';
      const source = `\`\`\`mermaid\n${body}\n\`\`\``;
      const template = await renderTextTemplate(source);
      const [diagram] = listTemplateDiagrams(template, {
        expressions: template.expressions,
        values: [value]
      });
      if (diagram === undefined) {
        throw new Error('The Mermaid fence must produce a diagram.');
      }
      expect(await drawDiagram(diagram, 'light')).toEqual({problem: expect.any(String)});
    }
  );

  it('renders ordinary live Mermaid label text without entity spellings or added nodes', async () => {
    const source = '```mermaid\nflowchart TB\nA["${first}${last}"] --> B["Finish"]\n```';
    const template = await renderTextTemplate(source);
    const [diagram] = listTemplateDiagrams(template, {
      expressions: template.expressions,
      values: ['Live', '🚀']
    });
    if (diagram === undefined) {
      throw new Error('The Mermaid fence must produce a diagram.');
    }
    const drawing = await drawDiagram(diagram, 'light');
    if (!('svg' in drawing)) {
      throw new Error(drawing.problem);
    }
    const svg = new DOMParser().parseFromString(drawing.svg, 'image/svg+xml');
    expect([...svg.querySelectorAll('text')].map(node => node.textContent)).toContain('Live🚀');
    expect(svg.querySelectorAll('.node')).toHaveLength(2);
  });

  it('fills live Mermaid labels on both ends of a link, and on a node a link continues from', async () => {
    const source =
      '```mermaid\nflowchart LR\nall["${all} planets"] --> ringed["${ringed} with rings"]\nringed -.-> gas["${gas} gas giants"]\n```';
    const template = await renderTextTemplate(source);
    const [diagram] = listTemplateDiagrams(template, {
      expressions: template.expressions,
      values: ['8', '4', '2']
    });
    if (diagram === undefined) {
      throw new Error('The Mermaid fence must produce a diagram.');
    }
    const drawing = await drawDiagram(diagram, 'light');
    if (!('svg' in drawing)) {
      throw new Error(drawing.problem);
    }
    const svg = new DOMParser().parseFromString(drawing.svg, 'image/svg+xml');
    const labels = [...svg.querySelectorAll('text')].map(node => node.textContent);
    expect(labels).toEqual(expect.arrayContaining(['8 planets', '4 with rings', '2 gas giants']));
    expect(svg.querySelectorAll('.node')).toHaveLength(3);
  });

  it.each(['A -->|"${value}"| B', 'A -- "${value}" --> B', 'A --> "${value}"', 'A --${value}> B["Finish"]'])(
    'refuses a live Mermaid value on or inside a link: %s',
    async body => {
      const template = await renderTextTemplate(`\`\`\`mermaid\nflowchart TB\n${body}\n\`\`\``);
      const [diagram] = listTemplateDiagrams(template, {
        expressions: template.expressions,
        values: ['Live']
      });
      if (diagram === undefined) {
        throw new Error('The Mermaid fence must produce a diagram.');
      }
      expect(await drawDiagram(diagram, 'light')).toEqual({problem: expect.any(String)});
    }
  );

  it.each(['" ] --> injected["', '<b>changed</b>', '$$x^2$$', 'ﬂ°34¶ß', 'line\nbreak'])(
    'refuses live Mermaid label text that cannot stay literal: %s',
    async value => {
      const source = '```mermaid\nflowchart TB\nA["${value}"]\n```';
      const template = await renderTextTemplate(source);
      const [diagram] = listTemplateDiagrams(template, {
        expressions: template.expressions,
        values: [value]
      });
      if (diagram === undefined) {
        throw new Error('The Mermaid fence must produce a diagram.');
      }
      expect(await drawDiagram(diagram, 'light')).toEqual({problem: expect.any(String)});
    }
  );

  it.each([
    {body: 'A["${value}"]', values: ["Live %%{init: {'flowchart': {'nodeSpacing': 999}}}%% label"]},
    {body: 'A["Live %%${value}%% label"]', values: ["{init: {'flowchart': {'nodeSpacing': 999}}}"]},
    {body: 'A["${first}${last}"]', values: ['Live %%', "{init: {'flowchart': {'nodeSpacing': 999}}}%% label"]}
  ])('refuses live Mermaid directives across authored and live boundaries: %j', async ({body, values}) => {
    const source = `\`\`\`mermaid\nflowchart TB\n${body}\nB["Other"]\n\`\`\``;
    const template = await renderTextTemplate(source);
    const [diagram] = listTemplateDiagrams(template, {
      expressions: template.expressions,
      values
    });
    if (diagram === undefined) {
      throw new Error('The Mermaid fence must produce a diagram.');
    }
    expect(await drawDiagram(diagram, 'light')).toEqual({problem: expect.any(String)});
  });

  it('neutralizes authored Graphviz links before the SVG is placed in an isolated image', async () => {
    const drawing = await drawDiagram(
      {
        language: 'dot',
        source:
          'digraph { a[label="JavaScript", URL="javascript:alert(1)", target="_top"]; b[label="Data", href="data:text/html,<script>alert(1)</script>"]; a -> b; }'
      },
      'light'
    );
    if (!('svg' in drawing)) {
      throw new Error(drawing.problem);
    }
    const svg = new DOMParser().parseFromString(drawing.svg, 'image/svg+xml');
    expect(svg.querySelector('script, a, [href], [*|href], [onload], [onclick]')).toBeNull();
    expect(svg.querySelector('text')?.textContent).toBe('JavaScript');
    expect(svg.documentElement.textContent).toContain('Data');
    const template = await renderTextTemplate('```dot\ndigraph { a }\n```');
    const html = new DOMParser().parseFromString(
      fillTextTemplate(template, undefined, undefined, [{drawing, isStale: false}]),
      'text/html'
    );
    expect(html.querySelector('svg, a, script')).toBeNull();
    expect(html.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/);
  });
});

it('checks each diagram source once, so a cell’s prose edit asks no library again', async () => {
  const source = 'digraph { checked -> once }';
  const first = checkDiagram('dot', source);
  expect(checkDiagram('dot', source)).toBe(first);
  expect(await first).toBeUndefined();
  expect(checkDiagram('dot', source)).toBe(first);
}, 30_000);
