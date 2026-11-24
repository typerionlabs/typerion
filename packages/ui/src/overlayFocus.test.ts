import {expect, onTestFinished, test} from 'vitest';

import {focusOverlayControl} from '#/overlayFocus.ts';

/*
 * Tests.
 */

test('overlay entry skips hidden, disabled and negative-tab-order controls', () => {
  const root = document.createElement('section');
  root.innerHTML =
    '<button hidden>Hidden</button><button style="visibility:hidden">Invisible</button><button disabled>Disabled</button><button tabindex="-1">Skipped</button><button>Ready</button>';
  document.body.append(root);
  onTestFinished(() => root.remove());
  focusOverlayControl(root);
  expect(document.activeElement?.textContent).toBe('Ready');
});

test('an overlay without controls keeps focus on its root so Escape stays within reach', () => {
  const root = document.createElement('section');
  root.tabIndex = -1;
  root.textContent = 'No actions yet.';
  document.body.append(root);
  onTestFinished(() => root.remove());
  focusOverlayControl(root);
  expect(document.activeElement).toBe(root);
});
