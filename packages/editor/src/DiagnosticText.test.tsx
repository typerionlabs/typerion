import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {createDiagnosticText, DiagnosticText} from '#/DiagnosticText.tsx';

/*
 * Tests.
 */

test('keeps instructions as literal code in both the problem list and the DOM-owned tooltip', async () => {
  const message = 'Use `view.append(<svg>)`.\nKeep <img src=x onerror=alert(1)> and an unmatched ` literal.';
  const screen = await render(<DiagnosticText message={message} />);
  const tooltip = createDiagnosticText(message);
  for (const surface of [screen.container, tooltip]) {
    expect(surface.querySelector('code')?.textContent).toBe('view.append(<svg>)');
    expect(surface.textContent).toBe(
      'Use view.append(<svg>).\nKeep <img src=x onerror=alert(1)> and an unmatched ` literal.'
    );
    expect(surface.querySelector('svg, img')).toBeNull();
  }
});
