import DOMPurify from 'dompurify';

/*
 * Helpers.
 */

/** Sanitized SVG is additionally isolated in an image, never inserted into the app's DOM. */
export function sanitizeDiagramSvg(svg: string): string {
  const clean = DOMPurify.sanitize(svg, {
    USE_PROFILES: {svg: true, svgFilters: true, html: true, mathMl: true},
    ADD_TAGS: ['foreignObject', 'style'],
    HTML_INTEGRATION_POINTS: {foreignobject: true, 'annotation-xml': true},
    FORBID_TAGS: ['script', 'a', 'image'],
    FORBID_ATTR: ['href', 'xlink:href'],
    RETURN_DOM_FRAGMENT: true
  });
  const root = clean.querySelector('svg');
  const viewBox = root?.viewBox.baseVal;
  if (
    root === null ||
    viewBox === undefined ||
    !Number.isFinite(viewBox.width) ||
    !Number.isFinite(viewBox.height) ||
    viewBox.width <= 0 ||
    viewBox.height <= 0
  ) {
    throw new Error('The diagram renderer did not produce a sized SVG.');
  }
  root.setAttribute('width', String(Math.ceil(viewBox.width)));
  root.setAttribute('height', String(Math.ceil(viewBox.height)));
  root.removeAttribute('style');
  // An SVG image cannot navigate, execute scripts or apply its CSS to the embedding document.
  return new XMLSerializer().serializeToString(root);
}
