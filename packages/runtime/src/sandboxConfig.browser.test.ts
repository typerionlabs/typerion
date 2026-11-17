import {describe, expect, test} from 'vite-plus/test';

import {computeSandboxPolicy, fillSandboxConfig, readAllowedAppOrigins} from '#/sandboxConfig.ts';

/*
 * Constants.
 */

const BUILT_PAGE = '<head><meta name="typerion-sandbox-config" content="" /></head>';

const APP_ORIGINS = ['http://127.0.0.1:5280', 'https://typerion.dev'];

/*
 * Tests.
 */

describe('computeSandboxPolicy', () => {
  test('lets every app origin the config allows frame the page, and no other', () => {
    expect(computeSandboxPolicy('/runtime.html', {appOrigins: APP_ORIGINS})).toMatch(
      /; frame-ancestors http:\/\/127\.0\.0\.1:5280 https:\/\/typerion\.dev$/
    );
  });

  test('lets the runtime page take scripts from esm.sh, where cell packages load, and a view page from no host', () => {
    const runtimePolicy = computeSandboxPolicy('/runtime.html', {appOrigins: APP_ORIGINS});
    const viewPolicy = computeSandboxPolicy('/view.html', {appOrigins: APP_ORIGINS});

    expect(runtimePolicy).toMatch(/^script-src 'self' blob: 'unsafe-eval' https:\/\/esm\.sh;/);
    expect(viewPolicy).toMatch(/^script-src 'self' blob: 'unsafe-eval';/);
  });

  test('lets a display page reach no host but its own and its chart libraries’ CDN', () => {
    const policy = computeSandboxPolicy('/display.html', {appOrigins: APP_ORIGINS});

    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toMatch(/img-src[^;]*(https?:|\*)/);
  });

  test('lets the runtime files page read its own origin alone, framed only by the app', () => {
    expect(computeSandboxPolicy('/runtime-files.html', {appOrigins: APP_ORIGINS})).toBe(
      `default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors ${APP_ORIGINS.join(' ')}`
    );
  });

  test('refuses a config with no app origin, which would let any site frame the page', () => {
    expect(() => computeSandboxPolicy('/runtime.html', {appOrigins: []})).toThrow(
      "The sandbox config isn't valid"
    );
  });

  test.each([
    'https://*',
    'https://*.example.com',
    'https://a.dev;sandbox',
    'https://a.dev,*',
    "https://a.dev'",
    'https://a$`.dev',
    'http://[::1]:5280',
    "http://a.test 'unsafe-inline'",
    'ws://a.dev',
    'https://a.dev/'
  ])('refuses %s as an app origin, which would widen or break the policy', origin => {
    expect(() => computeSandboxPolicy('/runtime.html', {appOrigins: [origin]})).toThrow(
      'an origin with a plain host'
    );
  });
});

describe('fillSandboxConfig', () => {
  test('fills the tag with what the page reads back', () => {
    const filled = fillSandboxConfig(BUILT_PAGE, {appOrigins: APP_ORIGINS});

    expect(readAllowedAppOrigins(parsePage(filled))).toEqual(APP_ORIGINS);
  });
});

describe('readAllowedAppOrigins', () => {
  test('refuses a page whose tag its server never filled, so it never starts', () => {
    expect(() => readAllowedAppOrigins(parsePage(BUILT_PAGE))).toThrow(
      'has no valid typerion-sandbox-config tag'
    );
  });
});

/*
 * Helpers.
 */

function parsePage(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}
