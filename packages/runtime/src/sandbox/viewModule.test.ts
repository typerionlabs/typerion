import {describe, expect, test} from 'vite-plus/test';

import {createCellFace} from '#/sandbox/cellFace.ts';
import {effect, signal} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {createViewModule} from '#/sandbox/viewModule.ts';

/*
 * Constants.
 */

const THEME = signal<'light' | 'dark'>('light');

const MODULE = createViewModule({
  binding: undefined,
  scope: {effect, addDisposer: () => undefined},
  onLegend: () => undefined,
  visible: signal(true),
  theme: THEME,
  reducedMotion: signal(false),
  face: createCellFace(),
  selectChart: () => {
    throw new Error('No chart picks here.');
  },
  selectRows: () => {
    throw new Error('No table selects here.');
  }
});

/*
 * Tests.
 */

describe('createViewModule', () => {
  test('gives a cell with no view a `view` that says so when it is used', () => {
    const view = MODULE.view as HTMLElement;

    expect(() => view.append('x')).toThrow('`view` needs a view');
  });

  test.each(['theme', 'visible', 'reducedMotion'])('gives %s to read, never to set for every cell', name => {
    expect(MODULE[name]).not.toHaveProperty('set');
  });

  test('gives the page’s theme as it changes', () => {
    const theme = MODULE.theme as Signal<string>;

    THEME.set('dark');

    expect(theme.get()).toBe('dark');
  });
});
