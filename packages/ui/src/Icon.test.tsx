import '#/index.css';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';

/*
 * Tests.
 */

test('an icon with an empty or blank name refuses, saying what to do instead', () => {
  for (const label of ['', '   ']) {
    expect(() => renderToString(<Icon glyph={checkGlyph} label={label} />)).toThrow(
      "Icon's `label` is empty. Omit `label` for a decorative icon, or give it the words that name it."
    );
  }
});

test('an icon without a name is hidden from assistive technology, and one with a name is an image of it', async () => {
  const screen = await render(
    <>
      <Icon glyph={checkGlyph} />
      <Icon glyph={checkGlyph} label="Done" />
    </>
  );
  const [decorative] = screen.container.querySelectorAll('svg');
  expect(decorative?.getAttribute('aria-hidden')).toBe('true');
  await expect.element(screen.getByRole('img', {name: 'Done'})).toBeInTheDocument();
});
