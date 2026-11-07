import '#/index.css';
import {EditorView} from '@codemirror/view';
import {INK_COLORS, MORE_CONTRAST_INK_COLORS} from '@typerionlabs/runtime/theme';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {expectViewFrameText, renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {ViewFrame} from '#/ViewFrame.tsx';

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

test('legend inks follow live contrast changes and return to the default palette', async () => {
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [{name: 'prefers-contrast', value: 'no-preference'}]
  });
  try {
    const screen = await render(
      <ViewFrame
        cellName="sketch"
        sandboxOrigin={window.location.origin}
        legend={[{ink: 'blue', label: 'water'}]}
        completedRevision={0}
      />
    );
    const entry = screen.getByRole('listitem');
    const normal = INK_COLORS.blue;
    const contrast = MORE_CONTRAST_INK_COLORS.blue;
    await vi.waitFor(() =>
      expect((entry.element() as HTMLElement).style.getPropertyValue('--ink')).toBe(
        `light-dark(${normal.light}, ${normal.dark})`
      )
    );

    await cdp().send('Emulation.setEmulatedMedia', {
      features: [{name: 'prefers-contrast', value: 'more'}]
    });
    await vi.waitFor(() =>
      expect((entry.element() as HTMLElement).style.getPropertyValue('--ink')).toBe(
        `light-dark(${contrast.light}, ${contrast.dark})`
      )
    );

    await cdp().send('Emulation.setEmulatedMedia', {
      features: [{name: 'prefers-contrast', value: 'no-preference'}]
    });
    await vi.waitFor(() =>
      expect((entry.element() as HTMLElement).style.getPropertyValue('--ink')).toBe(
        `light-dark(${normal.light}, ${normal.dark})`
      )
    );
  } finally {
    await cdp().send('Emulation.setEmulatedMedia', {features: []});
  }
});

test(
  'a retained drawing keeps its latest live legend through failed and skipped replacements until both commit',
  async () => {
    const source = [
      "import {legend, view} from 'typerion:view';",
      "import {available} from 'cell:dep';",
      'const document = view.ownerDocument;',
      "legend([{ink: 'blue', label: 'Original legend'}]);",
      "document.getElementById('surface')!.textContent = 'Original drawing';",
      "document.getElementById('update-legend')!.onclick = () => legend([{ink: 'blue', label: 'Latest live legend'}]);",
      'export const committed = available;'
    ].join('\n');
    const screen = await renderRunnablePage(`---
typerion: 1
title: 'Retained legend'
summary: ''
---

\`\`\`ts {#dep}
export const available = 1;
\`\`\`

\`\`\`ts {#sketch}
${source}
\`\`\`

\`\`\`html {for=sketch}
<div id="surface" data-view style="min-height: 120px">Shell</div>
<button id="update-legend" type="button">Update live legend</button>
\`\`\`
`);
    const original = screen.getByTitle('View of cell sketch');
    await expectViewFrameText(original, 'Original drawing');
    await expect
      .element(screen.getByRole('list', {name: 'Legend of cell sketch'}))
      .toHaveTextContent('Original legend');
    await expect
      .element(
        screen
          .getByRole('article', {name: 'Cell sketch'})
          .getByRole('group', {name: 'Exports'})
          .getByRole('listitem')
      )
      .toHaveTextContent('committed1');
    // A live legend message updates the displayed legend without another successful output commit.
    await userEvent.click(page.frameLocator(original).getByRole('button', {name: 'Update live legend'}));
    await expect
      .element(screen.getByRole('list', {name: 'Legend of cell sketch'}))
      .toHaveTextContent('Latest live legend');
    const originalFrame = original.element();
    await userEvent.click(screen.getByRole('button', {name: 'sketch', exact: true}));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), 'renamed');
    await userEvent.keyboard('{Enter}');
    const previous = screen.getByTitle('Previous view of cell renamed');
    const legend = screen.getByRole('list', {name: 'Legend of cell renamed'});
    const failedSource = source.replace('Original legend', 'Failed legend').replace("'blue'", "'orange'");
    await replaceViewSource(
      'renamed',
      `${failedSource}\nthrow new Error('Replacement legend must not commit.');`
    );
    await userEvent.click(screen.getByRole('button', {name: 'Run all', exact: true}));
    await expect
      .element(
        screen
          .getByRole('region', {name: 'Output of cell renamed'})
          .getByText(/Replacement legend must not commit\./)
      )
      .toBeVisible();
    expect(previous.element()).toBe(originalFrame);
    await expectViewFrameText(previous, 'Original drawing');
    await expect.element(legend).toHaveTextContent('Latest live legend');

    try {
      await cdp().send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-contrast', value: 'more'}]});
      const ink = MORE_CONTRAST_INK_COLORS.blue;
      await vi.waitFor(() =>
        expect((legend.getByRole('listitem').element() as HTMLElement).style.getPropertyValue('--ink')).toBe(
          `light-dark(${ink.light}, ${ink.dark})`
        )
      );

      await replaceViewSource('renamed', source);
      await replaceViewSource(
        'dep',
        "throw new Error('Unavailable at runtime.');\nexport const available = 1;"
      );
      await userEvent.click(screen.getByRole('button', {name: 'Run all', exact: true}));
      await expect
        .element(
          screen
            .getByRole('article', {name: 'Cell renamed'})
            .getByText('Skipped because cell dep did not finish.')
        )
        .toBeVisible();
      expect(previous.element()).toBe(originalFrame);
      await expectViewFrameText(previous, 'Original drawing');
      await expect.element(legend).toHaveTextContent('Latest live legend');

      await replaceViewSource('dep', 'export const available = 2;');
      await replaceViewSource(
        'renamed',
        source
          .replace('Original legend', 'Replacement legend')
          .replace("'blue'", "'green'")
          .replace('Original drawing', 'Replacement drawing')
      );
      await userEvent.click(screen.getByRole('button', {name: 'Run all', exact: true}));
      await expectViewFrameText(
        screen.getByTitle('View of cell renamed', {exact: true}),
        'Replacement drawing'
      );
      await expect.element(legend).toHaveTextContent('Replacement legend');
      expect(originalFrame.isConnected).toBe(false);
    } finally {
      await cdp().send('Emulation.setEmulatedMedia', {features: []});
    }
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

async function replaceViewSource(cellName: string, source: string): Promise<void> {
  const content = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.cm-content[aria-label="Source of cell ${cellName}"]`);
    expect(found).not.toBeNull();
    return found!;
  });
  const view = EditorView.findFromDOM(content);
  expect(view).not.toBeNull();
  view!.dispatch({changes: {from: 0, to: view!.state.doc.length, insert: source}});
}
