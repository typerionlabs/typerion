import '#/index.css';
import {expect, onTestFinished, test} from 'vitest';
import {cdp} from 'vitest/browser';

import {renderOnServer} from '#/hydration.fixture.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
import {TabBar} from '#/TabBar.tsx';
import {TabNavigation} from '#/TabNavigation.tsx';

/*
 * Constants.
 */

const LINKS = [
  {href: '/try', label: 'Try it'},
  {href: '/examples', label: 'Examples'}
];
const FRAME_COUNT = 12;
const CPU_SLOWDOWN = 6;

/*
 * Tests.
 */

for (const mode of ['light', 'dark'] as const) {
  for (const zoom of [1, 1.25, 2]) {
    test.each([1, 2, 3])(
      `underlines keep their exact painted boxes through hydration in ${mode} at ${zoom} zoom and %ix DPR`,
      async dpr => {
        await emulateReaderMode(mode);
        await cdp().send('Emulation.setCPUThrottlingRate', {rate: CPU_SLOWDOWN});
        await cdp().send('Emulation.setDeviceMetricsOverride', {
          width: 1280,
          height: 720,
          deviceScaleFactor: dpr,
          mobile: false
        });
        onTestFinished(async () => {
          await cdp().send('Emulation.setCPUThrottlingRate', {rate: 1});
          await cdp().send('Emulation.clearDeviceMetricsOverride');
          await emulateReaderMode('light');
        });
        const server = renderOnServer(
          <div style={{zoom, padding: '0.375px', width: '311.375px'}}>
            <TabNavigation label="Pages" links={LINKS} currentHref="/try" />
            <TabBar
              label="Panels"
              tabs={LINKS.map(link => ({value: link.href, label: link.label, panel: <p>{link.href}</p>}))}
              defaultValue="/try"
            />
          </div>
        );
        await document.fonts.ready;
        const read = () =>
          [...server.container.querySelectorAll('a[aria-current], label:has(input:checked)')].map(face => {
            const indicator = [...face.parentElement!.querySelectorAll('[data-tab-indicator]')].find(
              element => getComputedStyle(element).visibility === 'visible'
            );
            const element = indicator ?? face;
            const style = getComputedStyle(element);
            const box = element.getBoundingClientRect();
            const height = Number.parseFloat(style.borderBottomWidth) * zoom;
            return {
              top: box.bottom - height,
              height,
              left: box.left,
              width: box.width,
              color: style.borderBottomColor,
              radius: [style.borderBottomLeftRadius, style.borderBottomRightRadius]
            };
          });
        const first = read();
        const frames = sampleFrames(FRAME_COUNT, read);
        await server.hydrate();
        for (const frame of await frames) {
          expect(frame).toEqual(first);
        }
      }
    );
  }
}

/*
 * Helpers.
 */

/**
 * Samples on the browser's paint clock, so hydration cannot skip an intermediate frame.
 * @sideEffect Schedules frame callbacks.
 */
async function sampleFrames<Value>(count: number, read: () => Value): Promise<Value[]> {
  if (count === 0) {
    return [];
  }
  await new Promise(requestAnimationFrame);
  return [read(), ...(await sampleFrames(count - 1, read))];
}
