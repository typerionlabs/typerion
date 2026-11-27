import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const STARS_PATH = '/examples/stars';
const STARS_TITLE = 'The colors of stars';
const STARS_SECTION = 'The glow and the color';
const PREPARE_MS = 60_000;

/*
 * Tests.
 */

test("a library article's text is in the page the server sends, before any code runs", async ({request}) => {
  const response = await request.get(STARS_PATH, {timeout: PREPARE_MS});

  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain(`<title>${STARS_TITLE} · Typerion</title>`);
  expect(html).toContain(STARS_SECTION);
  expect(html.match(/<meta name="description"/g)).toHaveLength(1);
  // A link to it previews with its light card, at an absolute address on the app's own origin.
  const origin = new URL(response.url()).origin;
  const image = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1] ?? '';
  expect(image.startsWith(`${origin}/`)).toBe(true);
  expect(html).toContain(`<link rel="canonical" href="${origin}${STARS_PATH}"`);
  expect(html).toContain(`<meta property="og:url" content="${origin}${STARS_PATH}"`);
  expect(html).toContain(`<meta property="og:image:alt" content="The opening view of ${STARS_TITLE}"`);
  const card = await request.get(image);
  expect(card.status()).toBe(200);
  expect(card.headers()['content-type']).toBe('image/webp');
});

test("an article's old editor address moves to it for good, and an address the library lacks isn't there", async ({
  request
}) => {
  const moved = await request.get(`${STARS_PATH}/edit`, {maxRedirects: 0});
  expect(moved.status()).toBe(308);
  expect(new URL(moved.headers().location ?? '', 'http://app').pathname).toBe(STARS_PATH);

  const missing = await request.get('/examples/not-in-the-library');
  expect(missing.status()).toBe(404);
  const missingHtml = await missing.text();
  expect(missingHtml).toContain('No such node');
  expect(missingHtml).toContain('Nothing lives at <code>examples/not-in-the-library</code>.');
});
