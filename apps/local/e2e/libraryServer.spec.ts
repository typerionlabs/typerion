import {gotoHydrated} from './page.fixture.ts';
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

test('built-in headers return to the local home section at desktop and phone widths', async ({page}) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height: 900});
    for (const {path, label, href} of [
      {path: '/examples/typescript-imports', label: 'Examples', href: '/#articles'},
      {path: STARS_PATH, label: 'Examples', href: '/#articles'},
      {path: '/constants/math', label: 'Constants', href: '/#constants'}
    ]) {
      await gotoHydrated(page, path);
      const parent = page.locator('[data-page-bar]').getByRole('link', {name: label, exact: true});
      await expect(parent).toBeVisible();
      await expect(parent).toHaveAttribute('href', href);
      await parent.click();
      await expect(page).toHaveURL(href);
      const anchor = new URL(href, page.url()).hash;
      await expect(page.locator(anchor)).toBeInViewport();
      const bar = await page.locator('[data-page-bar]').boundingBox();
      await expect
        .poll(() =>
          page
            .locator(anchor)
            .getByRole('heading', {level: 2})
            .evaluate(element => element.getBoundingClientRect().top)
        )
        .toBeGreaterThanOrEqual(bar!.y + bar!.height);
    }
  }
});

test('the renamed Languages section keeps its old local bookmark', async ({page}) => {
  await gotoHydrated(page, '/#start-here');
  await expect(
    page.locator('#start-here').getByRole('heading', {name: 'Languages', exact: true})
  ).toBeInViewport();
});

test("a library article's text is in the page the server sends, before any code runs", async ({request}) => {
  const response = await request.get(STARS_PATH, {timeout: PREPARE_MS});

  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain(`<title>${STARS_TITLE} · Typerion</title>`);
  expect(html).toContain(STARS_SECTION);
  // Its prose arrives prepared: headings with their anchors, typeset math and linked citations.
  expect(html).toContain('<h2 id="the-glow-and-the-color" data-heading=');
  expect(html).toContain('class="katex"');
  expect(html).toContain('class="citation"');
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

test('a saved chart paints before page scripts or a runtime can run', async ({browser, viewport}) => {
  const context = await browser.newContext({javaScriptEnabled: false, viewport});
  try {
    const page = await context.newPage();
    await page.goto('/examples/charts');
    const image = page.locator('img[data-recorded-figure="lasso"]');
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  } finally {
    await context.close();
  }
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
  expect(missingHtml).toContain('This page doesn’t exist');
  expect(missingHtml).toContain(
    'There’s no page at <code class="ty-inline-code">examples/not-in-the-library</code>.'
  );
});

test('the removed checkout article is a server-rendered not-found page, without a redirect', async ({
  request
}) => {
  const missing = await request.get('/examples/checkout', {maxRedirects: 0});
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain(
    'There’s no page at <code class="ty-inline-code">examples/checkout</code>.'
  );
});

test('a reader runtime receives live motion preferences without intercepting the page', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await gotoHydrated(page, '/examples/typescript-imports');
  await page.getByRole('slider', {name: 'amount', exact: true}).focus();
  const runtime = page.getByTitle('Notebook runtime', {exact: true});
  await expect(runtime).toHaveAttribute('src', /\/runtime\.html/u);
  const frame = await (await runtime.elementHandle())?.contentFrame();
  if (frame === undefined || frame === null) {
    throw new Error('The reader has no runtime frame.');
  }
  await frame.waitForLoadState('domcontentloaded');
  await frame.evaluate(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    preference.addEventListener('change', () => {
      document.documentElement.dataset.motion = preference.matches ? 'reduced' : 'full';
    });
  });
  await page.emulateMedia({reducedMotion: 'reduce'});
  await expect.poll(() => frame.evaluate(() => document.documentElement.dataset.motion)).toBe('reduced');

  expect(
    await runtime.evaluate(element => {
      const box = element.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element;
    })
  ).toBe(false);
});
