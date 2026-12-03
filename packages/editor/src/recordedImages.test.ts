import {expect, onTestFinished, test} from 'vitest';

import {sizeRecordedImages} from '#/recordedImages.ts';

/*
 * Tests.
 */

test('reserves decoded dimensions without changing the original source, alt text or surrounding content', () => {
  const html =
    '<p>Before <img src="https://example.test/picture?a=1&amp;b=2" alt="The valley" title="At noon"> after.</p><img src="other.png" alt="Other">';
  const sized = sizeRecordedImages(html, [
    {src: 'https://example.test/picture?a=1&b=2', width: 800, height: 1200}
  ]);
  expect(sized).toContain(
    'src="https://example.test/picture?a=1&amp;b=2" alt="The valley" title="At noon" width="800" height="1200"'
  );
  expect(sized).toContain('aspect-ratio:800/1200');
  expect(sized).toContain('object-fit:contain');
  expect(sized).toContain(' after.</p><img src="other.png" alt="Other">');
});

test('a fresh recording holds its ratio before and after an asset with a changed ratio decodes', async () => {
  const src =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=';
  const root = document.createElement('div');
  root.style.width = '200px';
  root.innerHTML = sizeRecordedImages(
    `<img src="${src}" alt="Original" width="1" height="1" style="height:1px" />`,
    [{src, width: 320, height: 200}]
  );
  document.body.append(root);
  onTestFinished(() => root.remove());
  const image = root.querySelector('img')!;
  const first = image.getBoundingClientRect();
  expect([first.width, first.height]).toEqual([200, 125]);
  await image.decode();
  expect(image.naturalWidth).toBe(1);
  const settled = image.getBoundingClientRect();
  expect([settled.x, settled.y, settled.width, settled.height]).toEqual([
    first.x,
    first.y,
    first.width,
    first.height
  ]);
  expect(image.getAttribute('src')).toBe(src);
  expect(image.alt).toBe('Original');
});
