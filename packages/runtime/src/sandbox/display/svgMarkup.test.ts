import {describe, expect, test} from 'vite-plus/test';

import {parseSvgMarkup} from '#/sandbox/display/svgMarkup.ts';

/*
 * Tests.
 */

describe('parseSvgMarkup', () => {
  test('drops every script, handler, scripted link and animation that would set one', () => {
    const fragment = parseSvgMarkup(
      `<svg onload="x()"><script>x()</script><a xlink:href="java&#10;script:x()"><rect onclick="x()" /></a>
<set attributeName="xlink:href" to="javascript:x()" /><foreignObject><iframe></iframe><object></object></foreignObject></svg>`,
      document
    );

    expect(serialize(fragment)).toBe('<svg><a><rect></rect></a>\n<foreignObject></foreignObject></svg>');
  });

  test.each([
    [
      'a set whose target ends in a blank',
      '<svg><a><set attributeName="href " to="javascript:x()"></set></a></svg>'
    ],
    [
      'a set that turns another animation to a link',
      '<svg><set attributeName="attributeName" to="href"></set></svg>'
    ],
    [
      'an animated transform aimed at a link',
      '<svg><animateTransform attributeName="href" values="javascript:x()"></animateTransform></svg>'
    ],
    [
      'a template, whose content is a document of its own',
      '<svg><foreignObject><template><img onerror="x()"></template></foreignObject></svg>'
    ],
    ['a prefetch', '<link rel="prefetch" href="https://example.com/p"><svg></svg>']
  ])('drops %s', (_case, markup) => {
    expect(serialize(parseSvgMarkup(markup, document))).not.toMatch(
      /<(set|animateTransform|template|link)\b/
    );
  });

  test('keeps a link only within the figure, and data only as a picture', () => {
    const fragment = parseSvgMarkup(
      `<svg><a href="https://example.com/"></a><a href="data:image/svg+xml,x"></a><use href="data:image/svg+xml,x"></use><image href="data:image/png;base64,AA=="></image></svg>`,
      document
    );

    expect(serialize(fragment)).toBe(
      '<svg><a></a><a></a><use></use><image href="data:image/png;base64,AA=="></image></svg>'
    );
  });

  test('keeps what draws: styles, inks, plain links and animations that move things', () => {
    const markup =
      '<svg><style>circle { fill: red; }</style><a href="#part"><circle data-ink="blue"><animate attributeName="r" to="4"></animate></circle></a></svg>';

    expect(serialize(parseSvgMarkup(markup, document))).toBe(markup);
  });
});

/*
 * Helpers.
 */

function serialize(fragment: DocumentFragment): string {
  const holder = document.createElement('div');
  holder.append(fragment);
  return holder.innerHTML;
}
