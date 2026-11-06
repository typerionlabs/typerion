import {describe, expect, it} from 'vite-plus/test';

import {splitBody} from '#/body.ts';

/*
 * Tests.
 */

describe('splitBody', () => {
  it('does not close a backtick fence with a tilde line', () => {
    const [block] = splitBody('```ts {#a}\nlet x;\n~~~').blocks;
    expect(block).toMatchObject({kind: 'cell', fence: {isClosed: false, source: 'let x;\n~~~'}});
  });

  it('does not close a fence with a shorter run', () => {
    const [block] = splitBody('````ts {#a}\nlet x;\n```').blocks;
    expect(block).toMatchObject({kind: 'cell', fence: {isClosed: false, source: 'let x;\n```'}});
  });

  it('closes a fence with a longer run', () => {
    const [block] = splitBody('```ts {#a}\nlet x;\n`````').blocks;
    expect(block).toMatchObject({kind: 'cell', fence: {isClosed: true, source: 'let x;'}});
  });

  it('leaves a fence inside a list item or a quote out of the top-level blocks', () => {
    const {blocks} = splitBody('- item\n\n  ```ts {#a}\n  x\n  ```\n\n> ```ts {#b}\n> y\n> ```');
    expect(blocks.map(block => block.kind)).toEqual(['prose', 'prose']);
  });

  it('lets an id win over the companion and class', () => {
    const [block] = splitBody('```ts {#a for=b .lock}\nx\n```').blocks;
    expect(block?.kind).toBe('cell');
  });

  it('reads a marker comment and ignores other HTML', () => {
    const {blocks} = splitBody('<!-- cell intro {.wide} -->\n\n<!-- a note -->');
    expect(blocks).toEqual([
      expect.objectContaining({kind: 'marker', name: 'intro', from: 0}),
      expect.objectContaining({kind: 'prose', fence: undefined})
    ]);
  });

  it('gives each block its line span', () => {
    const {blocks, lines} = splitBody('Para\n\n```ts {#a}\nx\n```\n');
    expect(blocks.map(({from, to}) => [from, to])).toEqual([
      [0, 1],
      [2, 5]
    ]);
    expect(lines).toHaveLength(6);
  });
});
