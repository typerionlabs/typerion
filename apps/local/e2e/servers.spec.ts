import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

test('the app answers under 127.0.0.1, and its sandboxes under a notebook’s own name', async ({
  page,
  request,
  baseURL
}) => {
  const appPort = Number(new URL(String(baseURL)).port);
  await page.goto(`http://localhost:${appPort}/`);
  expect(new URL(page.url()).host).toBe(`127.0.0.1:${appPort}`);

  const sandboxPort = appPort + 1;
  const runtimePage = await request.get(`http://abc.localhost:${sandboxPort}/runtime.html`);
  const policy = runtimePage.headers()['content-security-policy']?.split('; ');
  expect(policy).toContain(`frame-ancestors http://127.0.0.1:${appPort}`);
  expect(policy).toContain(`script-src 'self' blob: 'unsafe-eval' https://esm.sh`);
  expect(await runtimePage.text()).toContain(`http://127.0.0.1:${appPort}`);
  // Under the app's own name, a sandbox would share the app's site.
  const sameSite = await request.get(`http://127.0.0.1:${sandboxPort}/runtime.html`);
  expect(sameSite.status()).toBe(421);
});

test('a sandbox can’t read the app, since the app allows no other origin', async ({request, baseURL}) => {
  const appPort = Number(new URL(String(baseURL)).port);
  const page = await request.get('/', {headers: {Origin: `http://abc.localhost:${appPort + 1}`}});
  expect(page.headers()['access-control-allow-origin']).toBeUndefined();
});
