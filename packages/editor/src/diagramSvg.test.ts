import {expect, it} from 'vitest';

import {sanitizeDiagramSvg} from '#/diagramSvg.ts';

/*
 * Constants.
 */

const XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const MATHML_NAMESPACE = 'http://www.w3.org/1998/Math/MathML';

/*
 * Tests.
 */

it('strips navigation, SVG image resources and active handlers while preserving safe HTML labels', () => {
  const svg = sanitizeDiagramSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)"><text>Label</text></a><image href="https://example.com/track"/><foreignObject><div xmlns="http://www.w3.org/1999/xhtml" onclick="bad()">HTML label</div></foreignObject><use href="https://example.com/remote.svg#x"/><rect width="10" height="10"/></svg>'
  );
  expect(svg).not.toMatch(/<script\b|\bonload=|\bonclick=|\bhref=|<image\b/i);
  expect(svg).toMatch(/<foreignObject(?:\s|>)/);
  expect(svg).toContain('HTML label');
  expect(svg).toContain('<rect');
});

it('rejects output that lacks a sized SVG instead of inserting an empty or arbitrary document', () => {
  expect(() => sanitizeDiagramSvg('<div>Not a drawing</div>')).toThrow('sized SVG');
});

it('sizes responsive SVGs by their natural layout and drops conflicting root sizing styles', () => {
  const svg = sanitizeDiagramSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="max-width:100%" viewBox="-4 -4 120.2 40.4"><rect width="1" height="1"/></svg>'
  );
  expect(svg).toContain('width="121"');
  expect(svg).toContain('height="41"');
  expect(svg).not.toContain('max-width');
  expect(() => sanitizeDiagramSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 0 10"/>')).toThrow(
    'sized SVG'
  );
});

it('retains readable XHTML label elements in their actual namespace, not just a foreignObject wrapper', () => {
  const svg = sanitizeDiagramSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><foreignObject width="100" height="40"><div xmlns="${XHTML_NAMESPACE}"><b>Readable label</b></div></foreignObject></svg>`
  );
  const rendered = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(rendered.querySelector('parsererror')).toBeNull();
  expect(rendered.getElementsByTagNameNS(XHTML_NAMESPACE, 'div')).toHaveLength(1);
  const labels = rendered.getElementsByTagNameNS(XHTML_NAMESPACE, 'b');
  expect(labels).toHaveLength(1);
  expect(labels.item(0)?.textContent).toBe('Readable label');
});

it('retains safe MathML equation structure inside XHTML diagram labels', () => {
  const svg = sanitizeDiagramSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><foreignObject width="100" height="40"><div xmlns="${XHTML_NAMESPACE}"><math xmlns="${MATHML_NAMESPACE}"><msup><mi>x</mi><mn>2</mn></msup></math></div></foreignObject></svg>`
  );
  const rendered = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(rendered.querySelector('parsererror')).toBeNull();
  expect(rendered.getElementsByTagNameNS(MATHML_NAMESPACE, 'math')).toHaveLength(1);
  expect(rendered.getElementsByTagNameNS(MATHML_NAMESPACE, 'msup')).toHaveLength(1);
  expect(rendered.getElementsByTagNameNS(MATHML_NAMESPACE, 'mi').item(0)?.textContent).toBe('x');
  expect(rendered.getElementsByTagNameNS(MATHML_NAMESPACE, 'mn').item(0)?.textContent).toBe('2');
});
