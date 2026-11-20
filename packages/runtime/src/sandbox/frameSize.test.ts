import {expect, onTestFinished, test} from 'vite-plus/test';

import {readSettledHeight} from '#/sandbox/frameSize.ts';

/*
 * Tests.
 */

test.each([
  {width: '0', expected: undefined},
  {width: '300px', expected: 0}
])(
  'a frame $width wide settles at $expected, so an empty one with a width still settles',
  async ({width, expected}) => {
    const frame = document.createElement('iframe');
    frame.style.width = width;
    frame.style.border = '0';
    frame.srcdoc = '<!doctype html><style>html, body { margin: 0; }</style>';
    const loaded = new Promise(resolve => frame.addEventListener('load', resolve, {once: true}));
    document.body.append(frame);
    onTestFinished(() => frame.remove());
    await loaded;

    expect(readSettledHeight(frame.contentDocument!)).toBe(expected);
  }
);
