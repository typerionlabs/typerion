import '#/index.css';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {cloudGlyph, windowGlyph} from '#/deferredGlyphs.tsx';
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

test.each([
  {glyph: cloudGlyph, label: 'Cloud'},
  {glyph: windowGlyph, label: 'Browser'}
])('$label centers its drawing on adjacent capitals at both label sizes', async ({glyph, label}) => {
  for (const size of ['xs', 'label'] as const) {
    const screen = await render(
      <div style={{display: 'flex', alignItems: 'baseline', fontSize: '13px'}}>
        <Icon glyph={glyph} size={size} alignment="cap" label={label} />
        <span>
          <span data-cap style={{display: 'inline-block', height: '1cap', width: 0}} />
          {label}
        </span>
      </div>
    );
    const icon = screen.getByRole('img', {name: label}).element() as unknown as SVGGraphicsElement;
    const drawing = icon.getBBox();
    const center = new DOMPoint(
      drawing.x + drawing.width / 2,
      drawing.y + drawing.height / 2
    ).matrixTransform(icon.getScreenCTM()!);
    const cap = screen.container.querySelector('[data-cap]')!.getBoundingClientRect();
    expect(Math.abs(center.y - (cap.top + cap.height / 2))).toBeLessThanOrEqual(0.5);
    await screen.unmount();
  }
});
