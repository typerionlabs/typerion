import {describe, expect, it} from 'vite-plus/test';

import {readFrontMatter} from '#/frontMatter.ts';

/*
 * Tests.
 */

describe('readFrontMatter', () => {
  it('reads an empty title and summary as none', () => {
    const read = readFrontMatter('---\ntyperion: 1\ntitle:\nsummary:\n---\n');
    expect(read).toMatchObject({title: '', summary: '', preview: undefined});
  });

  it.each(['​', ' ​\t', '  '])('reads the invisible title %j as none', title => {
    expect(readFrontMatter(`---\ntyperion: 1\ntitle: "${title}"\n---\n`).title).toBe('');
  });

  it('keeps a title with visible text among invisible', () => {
    expect(readFrontMatter('---\ntyperion: 1\ntitle: "​Hi"\n---\n').title).toBe('​Hi');
  });

  it.each([
    ['title: 123', 'title', 3],
    ['title: true', 'title', 3],
    ['summary: [a]', 'summary', 3],
    ['preview: 5', 'preview', 3],
    ['preview:', 'preview', 3]
  ])('refuses %s as a field of the wrong type', (line, field, errorLine) => {
    expect(() => readFrontMatter(`---\ntyperion: 1\n${line}\n---\n`)).toThrow(
      expect.objectContaining({
        code: 'invalid-front-matter-field',
        line: errorLine,
        message: expect.stringContaining(field)
      })
    );
  });

  it('reports the field error on the field own line, not the first', () => {
    expect(() => readFrontMatter('---\ntyperion: 1\ntitle: T\n\nsummary: 4\n---\n')).toThrow(
      expect.objectContaining({code: 'invalid-front-matter-field', line: 5})
    );
  });

  it.each(['', 'typerion: 0', 'typerion: "1"', 'typerion: yes'])(
    'refuses the version %j as missing',
    version => {
      expect(() => readFrontMatter(`---\n${version}\ntitle: T\n---\n`)).toThrow(
        expect.objectContaining({code: 'missing-version'})
      );
    }
  );

  it.each(['- a\n- b', 'just text', '42'])('refuses the front matter %j as no mapping', yaml => {
    expect(() => readFrontMatter(`---\n${yaml}\n---\n`)).toThrow(
      expect.objectContaining({code: 'front-matter-not-mapping', line: 2})
    );
  });

  it('refuses text with no opening dashes, or no closing line', () => {
    expect(() => readFrontMatter('typerion: 1\n')).toThrow(
      expect.objectContaining({code: 'missing-front-matter'})
    );
    expect(() => readFrontMatter('---\ntyperion: 1\n')).toThrow(
      expect.objectContaining({code: 'missing-front-matter'})
    );
  });

  it('refuses an alias bomb with a YAML error', () => {
    const bomb = [
      'a: &a [x, x, x, x, x, x, x, x, x, x]',
      'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]',
      'c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]',
      'd: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]',
      'e: [*d, *d, *d, *d, *d, *d, *d, *d, *d, *d]'
    ].join('\n');
    expect(() => readFrontMatter(`---\ntyperion: 1\n${bomb}\n---\n`)).toThrow(
      expect.objectContaining({code: 'front-matter-not-yaml'})
    );
  });
});
