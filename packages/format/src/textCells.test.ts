import {describe, expect, it} from 'vite-plus/test';

import {computeTextSource, computeUnmarkedTextName, readMarker, readMarkerFields} from '#/textCells.ts';

/*
 * Constants.
 */

const LINE = 3;

/*
 * Tests.
 */

describe('computeUnmarkedTextName', () => {
  it.each([
    [['text', 'text-2', 'text-3', 'text-4'], 'text-5'],
    [['text', 'text-3'], 'text-2'],
    [['text-2'], 'text']
  ])('names the next text cell past %j as %s', (taken, expected) => {
    expect(computeUnmarkedTextName(new Set(taken))).toBe(expected);
  });
});

describe('readMarker', () => {
  it.each([
    '<!-- cell -->',
    '<!--cell intro -->',
    '<!-- cell intro extra -->',
    '<!-- cell intro {#a} trailing -->',
    '<!-- note -->',
    '<div>cell intro</div>'
  ])('ignores %j', html => {
    expect(readMarker(html)).toBeUndefined();
  });

  it('returns a name as written, even when it is no valid cell name', () => {
    expect(readMarker('<!-- cell Bad_Name -->')?.name).toBe('Bad_Name');
  });
});

describe('readMarkerFields', () => {
  it('ignores an id, keeps classes, and splits off the read attribute', () => {
    const fields = readMarkerFields(
      {
        id: 'x',
        classes: ['wide'],
        attributes: [
          ['read', 'code'],
          ['note', 'n']
        ]
      },
      LINE
    );
    expect(fields).toEqual({read: ['code'], classes: ['wide'], attributes: [['note', 'n']]});
  });
});

describe('computeTextSource', () => {
  it('joins the lines and trims only the end', () => {
    expect(computeTextSource(['x', '  a', '', 'b  ', '', ''], 1, 6)).toBe('  a\n\nb');
  });
});
