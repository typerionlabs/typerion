import {describe, expect, test} from 'vite-plus/test';

import {showPlotly} from '#/sandbox/display/plotlyDisplay.ts';
import type {FigureValue} from '#/schemas/displays.ts';

/*
 * Tests.
 */

describe('Plotly display ownership', () => {
  test('releasing one graph leaves another graph and its keyboard details usable', async () => {
    const firstRoot = createRoot();
    const secondRoot = createRoot();
    const first = await showPlotly(firstRoot, pie('Earlier', 2), 'light', () => true);
    const second = await showPlotly(secondRoot, pie('Current', 7), 'light', () => true);
    if (first === undefined || second === undefined) {
      throw new Error('A current graph was not drawn.');
    }
    try {
      first.release();
      expect(firstRoot.querySelector('.pielayer')).toBeNull();
      expect(secondRoot.querySelectorAll('.pielayer .slice')).toHaveLength(1);
      secondRoot.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      expect(secondRoot.querySelector('[data-hover-said]')?.textContent).toContain('Label: Current');
      expect(secondRoot.querySelector('[data-hover-said]')?.textContent).toContain('Value: 7');
    } finally {
      first.release();
      second.release();
      firstRoot.remove();
      secondRoot.remove();
    }
  });

  test('rejects a drawing whose layout is not an object before loading a library', async () => {
    const display = {...pie('Invalid', 2), figureJson: '{"data":[],"layout":[]}'};
    await expect(showPlotly(document.createElement('div'), display, 'light', () => true)).rejects.toThrow(
      TypeError
    );
  });
});

/*
 * Helpers.
 */

/** @sideEffect Adds the display's actual available width to the test document. */
function createRoot(): HTMLElement {
  const root = document.createElement('div');
  root.style.width = '400px';
  document.body.append(root);
  return root;
}

function pie(label: string, value: number): Extract<FigureValue, {readonly kind: 'plotly'}> {
  return {
    kind: 'plotly',
    plotlyVersion: '4.1.1',
    figureJson: JSON.stringify({
      data: [{type: 'pie', labels: [label], values: [value]}],
      layout: {height: 300}
    })
  };
}
