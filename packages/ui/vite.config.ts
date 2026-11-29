import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

/*
 * Constants.
 */

/** Suites that run on a touch screen, in a browser that has been one since it started. */
const TOUCH_SUITES = 'src/**/*.touch.test.{ts,tsx}';
/** The few suites WebKit also runs, each where WebKit can differ from Chromium. */
const WEBKIT_SUITES = [
  // Wordmark geometry must survive font reselection in both layout engines.
  'src/Wordmark.test.tsx',
  // How a button's row lays out its label once the label overflows is the engine's.
  'src/recipes/button.test.tsx',
  // Covering panels and responsive focus transitions depend on native layout and focus.
  'src/SidePanel.test.tsx'
];

/*
 * Config.
 */

export default defineConfig({
  // React Aria's virtualizer reads this under a test `NODE_ENV`, and without it draws every row, as
  // for a DOM with no layout. A real browser lays rows out, so tests see the window a reader does.
  define: {'process.env.VIRT_ON': JSON.stringify('on')},
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {include: ['react-dom/server', 'storybook/internal/csf', 'storybook/preview-api']},
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./browserSetup.ts'],
    // One file at a time: files share the browser's one pointer and keyboard, so a hover or drag in
    // one file lands in another's page when they run together, as a first run's order lets them.
    fileParallelism: false,
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [
        {browser: 'chromium', exclude: [TOUCH_SUITES]},
        // Touch from the page's first load. On Linux, headless Chromium never gives a page a fine
        // pointer or hover again once it switches to touch, so a switch leaks into later files.
        {
          browser: 'chromium',
          name: 'chromium-touch',
          include: [TOUCH_SUITES],
          provider: playwright({contextOptions: {hasTouch: true}})
        },
        {browser: 'webkit', name: 'webkit', include: WEBKIT_SUITES}
      ]
    }
  }
});
