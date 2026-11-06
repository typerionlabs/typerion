import '#/index.css';
import {expect, test, vi} from 'vitest';
import {userEvent} from 'vitest/browser';

import {renderRunnablePage} from '#/runtimePage.fixture.tsx';

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: 'Sketch'
summary: ''
---

\`\`\`ts {#sketch}
import {legend} from 'typerion:view';

legend([{ink: 'blue', label: 'the water'}]);
\`\`\`

\`\`\`html {for=sketch}
<div style="height: 120px">A drawing</div>
\`\`\`
`;

const LOAD_TIMEOUT_MS = 30_000;

const TEST_TIMEOUT_MS = 60_000;

/*
 * Tests.
 */

test(
  "a view cell draws in its own frame, as tall as what it shows, with its legend as the page's text",
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();

    await userEvent.click(screen.getByRole('button', {name: 'Run cell sketch'}));

    await expect
      .element(screen.getByRole('list', {name: 'Legend of cell sketch'}), {timeout: LOAD_TIMEOUT_MS})
      .toHaveTextContent('the water');
    const frame = screen.getByTitle('View of cell sketch');
    await vi.waitFor(() => expect(frame.element().getBoundingClientRect().height).toBeGreaterThan(100));
  },
  TEST_TIMEOUT_MS
);
