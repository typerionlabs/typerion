import {expect, test, vi} from 'vite-plus/test';

import {updateChartTouchHint} from '#/sandbox/gestureHint.ts';

/*
 * Tests.
 */

test('hints once after a scrolling touch moves, and cancels the hint for a pinch or cancelled press', () => {
  const state: Parameters<typeof updateChartTouchHint>[0] = {press: undefined};
  const show = vi.fn();
  const send = (type: string, points: readonly {x: number; y: number}[]): void => {
    const touches = points.map(point => ({clientX: point.x, clientY: point.y})) as unknown as TouchList;
    updateChartTouchHint(state, {type, touches}, show);
  };
  send('touchstart', [{x: 20, y: 20}]);
  send('touchmove', [{x: 20, y: 30}]);
  expect(show).not.toHaveBeenCalled();
  send('touchmove', [{x: 20, y: 31}]);
  send('touchmove', [{x: 20, y: 50}]);
  expect(show).toHaveBeenCalledExactlyOnceWith('Use two fingers to move the chart');

  send('touchend', []);
  send('touchstart', [{x: 20, y: 20}]);
  send('touchstart', [
    {x: 20, y: 20},
    {x: 40, y: 20}
  ]);
  send('touchmove', [
    {x: 20, y: 50},
    {x: 60, y: 50}
  ]);
  send('touchend', [{x: 20, y: 50}]);
  send('touchmove', [{x: 20, y: 80}]);
  expect(show).toHaveBeenCalledOnce();

  send('touchstart', [{x: 20, y: 20}]);
  send('touchcancel', [{x: 20, y: 20}]);
  send('touchmove', [{x: 20, y: 50}]);
  expect(show).toHaveBeenCalledOnce();
  send('touchstart', [{x: 20, y: 20}]);
  send('touchmove', [{x: 20, y: 50}]);
  expect(show).toHaveBeenCalledTimes(2);
});
