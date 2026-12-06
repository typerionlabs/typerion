import '#/index.css';
import {EditorView} from '@codemirror/view';
import {INK_COLORS, MORE_CONTRAST_INK_COLORS} from '@typerionlabs/runtime/theme';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {expectViewFrameText, pressRunAll, renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {readInspectedValue} from '#/valueInspector.fixture.ts';
import {ViewFrame} from '#/ViewFrame.tsx';
import {DESKTOP_WIDTH, resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: 'Sketch'
summary: ''
---

\`\`\`ts {#sketch}
import {choice} from 'typerion:input';
import {caption, legend, readout} from 'typerion:view';

export const mode = choice({options: ['day', 'night'], value: 'night', label: 'Sky'});

legend([{ink: 'blue', label: 'the water'}]);
readout('Sirius\\nmagnitude -1.46');
caption('The brightest star in the night sky');
\`\`\`

\`\`\`html {for=sketch}
<div style="height: 120px">A drawing</div>
\`\`\`
`;

const FIGURE_NOTEBOOK = `---
typerion: 1
title: 'Figure'
summary: ''
---

\`\`\`ts {#sketch}
import {svg} from 'typerion:view';
svg('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><text x="12" y="30" fill="currentColor">A drawing</text></svg>');
\`\`\`
`;

const FORGED_SHORTCUT_NOTEBOOK = `---
typerion: 1
title: 'Untrusted shortcut'
summary: ''
---

\`\`\`ts {#sketch}
import {view} from 'typerion:view';
const button = view.querySelector('button');
if (button === null) { throw new Error('The probe needs its real button.'); }
button.addEventListener('click', () => {
  const appOrigin = new URL(location.href).searchParams.get('parent');
  if (appOrigin === null) { throw new Error('The runtime needs its parent origin.'); }
  parent.postMessage({
    channel: 'typerion-runtime', type: 'frame-shortcut', shortcut: 'Mod+E'
  }, appOrigin);
  parent.postMessage({type: 'shortcut-forgery-delivered'}, appOrigin);
});
export const ready = true;
\`\`\`

\`\`\`html {for=sketch}
<div data-view style="min-height: 120px"><button type="button">Try forged chord</button></div>
\`\`\`
`;

const WINDOW_WIDGET_NOTEBOOK = `---
typerion: 1
title: 'Window widget'
summary: ''
---

\`\`\`ts {#sketch}
import {view} from 'typerion:view';
const owner = view.ownerDocument.defaultView;
if (owner === null) { throw new Error('The widget needs its actual window.'); }
owner.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'e') {
    event.preventDefault();
    view.textContent = 'Window widget kept the chord';
  }
});
export const ready = true;
\`\`\`

\`\`\`html {for=sketch}
<div data-view style="min-height: 120px">Window widget ready</div>
\`\`\`
`;

const CONTROLS_NOTEBOOK = `---
typerion: 1
title: Controls beside code
summary: ""
---

\`\`\`ts {#sketch}
import {slider, toggle, choice, play, button} from 'typerion:input';
import {caption} from 'typerion:view';
export const heading = slider({label: 'Heading off the wind', min: 0, max: 180, value: 45, unit: 'deg'});
export const isFilled = toggle({label: 'Fill the gauge', value: true});
export const ink = choice({label: 'Ink', options: ['blue', 'orange', 'green', 'red', 'violet'], value: 'blue'});
export const clock = play({label: 'Sailing', duration: 10});
export const roll = button({label: 'Random amount'});
caption('A view with controls under it.');
\`\`\`

\`\`\`html {for=sketch}
<div style="height: 120px">A drawing</div>
\`\`\`
`;

const OUTPUT_INSET_PX = 12;
const CONTROL_WIDTHS = [
  {width: 1440, layout: 'split'},
  {width: 960, layout: 'split'},
  {width: 920, layout: 'stacked'},
  {width: 390, layout: 'stacked'}
] as const;

const LOAD_TIMEOUT_MS = 30_000;

const TEST_TIMEOUT_MS = 60_000;

const SAVED_VIEW_HEIGHT = 120;

/** An empty view document's height: its body before the cell's code adds anything. */
const EMPTY_VIEW_HEIGHT = 24;

const SHORTCUT_RESPONSE_TIMEOUT_MS = 5000;

const CDP_MODIFIERS = {Control: 2, Meta: 4, none: 0} as const;

const PHYSICAL_E_KEYS = [
  {name: 'non-Latin', key: 'у', isMatch: true},
  {name: 'accented Latin', key: 'é', isMatch: false}
] as const;

/*
 * Tests.
 */

test(
  'view figures name canvases, SVG and images without hiding their authored content',
  async () => {
    const views = [
      ['<canvas data-view width="200" height="100"></canvas>', 'Canvas'],
      ['<svg data-view viewBox="0 0 200 100"><title>The river</title></svg>', 'The river'],
      [
        '<img data-view width="200" height="100" alt="The valley" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=">',
        'The valley'
      ]
    ];
    for (const [html, name] of views) {
      const screen = await renderRunnablePage(`---
typerion: 1
title: Named views
summary: ""
---

\`\`\`ts {#sketch}
import {view} from 'typerion:view';
void view;
\`\`\`

\`\`\`html {for=sketch}
${html}
\`\`\`
`);
      await expect
        .element(screen.getByRole('figure', {name: `${name}. Cell sketch.`}), {
          timeout: LOAD_TIMEOUT_MS
        })
        .toBeInTheDocument();
      await screen.unmount();
    }
  },
  TEST_TIMEOUT_MS
);

test(
  'a view cell draws in its own frame, as tall as what it shows, with its legend, readout and caption in its figure and its controls after it',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();

    await userEvent.click(screen.getByRole('button', {name: 'Run cell sketch'}));

    await expect
      .element(screen.getByRole('list', {name: 'Legend of cell sketch'}), {timeout: LOAD_TIMEOUT_MS})
      .toHaveTextContent('the water');
    const readoutText = screen.getByLabelText('Readout of cell sketch');
    await expect
      .element(readoutText)
      .toHaveTextContent('Sirius magnitude -1.46', {normalizeWhitespace: true});
    expect((readoutText.element() as HTMLElement).innerText).toBe('Sirius\nmagnitude -1.46');
    const captionText = screen.getByText('The brightest star in the night sky').element();
    expect(captionText.tagName).toBe('FIGCAPTION');
    const controls = screen.getByRole('list', {name: 'Controls of cell sketch'}).element();
    // The picture and its words come first, and the controls under them, outside the figure.
    expect(controls.closest('figure')).toBeNull();
    expect(captionText.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    const frame = screen.getByTitle('View of cell sketch');
    await vi.waitFor(() => expect(frame.element().getBoundingClientRect().height).toBeGreaterThan(100));
  },
  TEST_TIMEOUT_MS
);

test(
  'view controls keep their inset as code and output cross the split boundary',
  async () => {
    await resizeViewport(DESKTOP_WIDTH);
    const screen = await renderRunnablePage(CONTROLS_NOTEBOOK);
    const controls = screen.getByRole('list', {name: 'Controls of cell sketch'});
    await expect.element(controls, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    const source = screen.container.querySelector('[data-cell-editor]')!;
    const figure = controls.element().closest('section')!;
    for (const {width, layout} of CONTROL_WIDTHS) {
      await page.viewport(width, 900);
      await expect
        .poll(() => {
          const editor = source.getBoundingClientRect();
          return figure.getBoundingClientRect().left >= editor.right ? 'split' : 'stacked';
        })
        .toBe(layout);
      const bounds = figure.getBoundingClientRect();
      for (const row of controls.element().children) {
        const box = row.getBoundingClientRect();
        expect(box.left - bounds.left).toBeGreaterThanOrEqual(OUTPUT_INSET_PX);
        expect(bounds.right - box.right).toBeGreaterThanOrEqual(OUTPUT_INSET_PX);
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    }
  },
  TEST_TIMEOUT_MS
);

test.each([
  {kind: 'view', source: NOTEBOOK, frameTitle: 'View of cell sketch'},
  {kind: 'figure', source: FIGURE_NOTEBOOK, frameTitle: 'Figure of cell sketch'}
])(
  'app mode shortcuts from a focused $kind keep the same runtime in Edit and Preview',
  async ({source, frameTitle}) => {
    await resizeViewport(DESKTOP_WIDTH);
    const screen = await renderRunnablePage(source);
    const mode = screen.getByRole('radiogroup', {name: 'Mode', exact: true});
    const modifier = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? 'Meta' : 'Control';
    const shortcut = `{${modifier}>}e{/${modifier}}`;
    const frame = screen.getByTitle(frameTitle);
    await expectViewFrameText(frame, 'A drawing');
    const runtime = screen.getByTitle('Notebook runtime').element();
    await userEvent.click(page.frameLocator(frame).getByText('A drawing'));
    await userEvent.keyboard(shortcut);
    await expect.element(mode.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
    await expectViewFrameText(frame, 'A drawing');
    await userEvent.click(page.frameLocator(frame).getByText('A drawing'));
    await userEvent.keyboard(shortcut);
    await expect.element(mode.getByRole('radio', {name: 'Edit', exact: true})).toBeChecked();
    expect(runtime.isConnected).toBe(true);
    expect(screen.getByTitle('Notebook runtime').element()).toBe(runtime);
  },
  TEST_TIMEOUT_MS
);

test(
  'a canvas finishes its animation-frame drawing before a mode handoff',
  async () => {
    await resizeViewport(DESKTOP_WIDTH);
    const screen = await renderRunnablePage(`---
typerion: 1
title: Canvas handoff
---

\`\`\`ts {#sketch}
import {canvas} from 'typerion:view';
canvas(({context, color}) => {
  context.fillStyle = color('blue');
  context.fillRect(20, 20, 200, 80);
  context.canvas.ownerDocument.querySelector('p')!.textContent = 'Canvas drawn';
});
\`\`\`

\`\`\`html {for=sketch}
<p>Awaiting paint</p>
<canvas data-view width="240" height="120"></canvas>
\`\`\`
`);
    const frame = screen.getByTitle('View of cell sketch', {exact: true});
    await expectViewFrameText(frame, 'Canvas drawn');
    for (const mode of ['Preview', 'Edit', 'Preview']) {
      await userEvent.click(screen.getByRole('radio', {name: mode, exact: true}));
      await expectViewFrameText(frame, 'Canvas drawn');
      const source = screen.getByRole('textbox', {name: 'Source of cell sketch', exact: true});
      if (mode === 'Preview') {
        await expect.element(source).not.toBeInTheDocument();
      } else {
        await expect.element(source).toBeInTheDocument();
      }
    }
  },
  TEST_TIMEOUT_MS
);

test.each([1440, 390])(
  'a retained view redraws through repeated mode switches after another cell runs at %i px',
  async width => {
    await resizeViewport(width);
    localStorage.clear();
    const screen = await renderRunnablePage(
      `${NOTEBOOK}\n\`\`\`ts {#other}\nconst runs = globalThis as typeof globalThis & {otherRuns?: number};\nexport const value = runs.otherRuns = (runs.otherRuns ?? 0) + 1;\n\`\`\`\n
\`\`\`ts {#hidden read="code"}\nexport const ready = true;\n\`\`\`\n
\`\`\`html {for=hidden}\n<p>Hidden drawing</p>\n\`\`\`\n`
    );
    const frame = screen.getByTitle('View of cell sketch', {exact: true});
    await expectViewFrameText(frame, 'A drawing');
    const drawnHeight = frame.element().parentElement!.getBoundingClientRect().height;
    const other = screen.getByRole('article', {name: 'Cell other'});
    await expect.poll(() => readInspectedValue(other.element(), 'value')).toBe('1');
    await userEvent.click(screen.getByRole('button', {name: 'Run cell other', exact: true}));
    await expect.poll(() => readInspectedValue(other.element(), 'value')).toBe('2');
    for (const mode of ['Preview', 'Edit', 'Preview', 'Edit']) {
      const radio = screen.getByRole('radio', {name: mode, exact: true});
      if (radio.query() === null) {
        await userEvent.click(screen.getByRole('button', {name: 'More actions', exact: true}));
        await userEvent.click(screen.getByRole('menuitemradio', {name: mode, exact: true}));
      } else {
        await userEvent.click(radio);
        await expect.element(radio).toBeChecked();
      }
      const source = screen.getByRole('textbox', {name: 'Source of cell sketch', exact: true});
      if (mode === 'Preview') {
        await expect.element(source).not.toBeInTheDocument();
      } else {
        await expect.element(source).toBeInTheDocument();
      }
      const reservedHeight = frame.element().parentElement!.getBoundingClientRect().height;
      await expectViewFrameText(frame, 'A drawing');
      await expect
        .element(screen.getByRole('list', {name: 'Legend of cell sketch'}))
        .toHaveTextContent('the water');
      expect(reservedHeight).toBe(drawnHeight);
      expect(frame.element().parentElement!.getBoundingClientRect().height).toBe(reservedHeight);
    }
  },
  TEST_TIMEOUT_MS
);

test(
  'on a second visit at the same width, a view opens at the height it drew at, so its draw moves nothing',
  async () => {
    localStorage.clear();
    const first = await renderRunnablePage(NOTEBOOK);
    await expect
      .element(first.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    await userEvent.click(first.getByRole('button', {name: 'Run cell sketch'}));
    const drawn = first.getByTitle('View of cell sketch');
    await vi.waitFor(() => expect(drawn.element().getBoundingClientRect().height).toBeGreaterThan(100));
    const drawnHeight = drawn.element().getBoundingClientRect().height;
    await first.unmount();

    const second = await renderRunnablePage(NOTEBOOK);
    await expect
      .element(second.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    const frame = second.getByTitle('View of cell sketch');
    await vi.waitFor(() => expect(frame.element().getBoundingClientRect().height).toBe(drawnHeight));
    const before = frame.element().getBoundingClientRect();
    await userEvent.click(second.getByRole('button', {name: 'Run cell sketch'}));
    await expectViewFrameText(frame, 'A drawing');
    const after = frame.element().getBoundingClientRect();

    expect({top: after.top, bottom: after.bottom}).toEqual({top: before.top, bottom: before.bottom});
  },
  TEST_TIMEOUT_MS
);

test.each(PHYSICAL_E_KEYS)(
  '$name physical E follows the host shortcut matcher from a view',
  async ({key, isMatch}) => {
    await resizeViewport(DESKTOP_WIDTH);
    const screen = await renderRunnablePage(NOTEBOOK);
    const frame = screen.getByTitle('View of cell sketch');
    await expectViewFrameText(frame, 'A drawing');
    await userEvent.click(page.frameLocator(frame).getByText('A drawing'));
    expect(document.activeElement).toBe(frame.element());
    const modifier = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? 'Meta' : 'Control';
    await cdp().send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code: 'KeyE',
      modifiers: CDP_MODIFIERS[modifier]
    });
    await cdp().send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code: 'KeyE',
      modifiers: CDP_MODIFIERS.none
    });
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await expect
      .element(
        screen
          .getByRole('radiogroup', {name: 'Mode'})
          .getByRole('radio', {name: isMatch ? 'Preview' : 'Edit', exact: true}),
        {timeout: SHORTCUT_RESPONSE_TIMEOUT_MS}
      )
      .toBeChecked();
  },
  TEST_TIMEOUT_MS
);

test(
  'window-level widget handlers keep their chord before the app bridge',
  async () => {
    await resizeViewport(DESKTOP_WIDTH);
    const screen = await renderRunnablePage(WINDOW_WIDGET_NOTEBOOK);
    await expect
      .poll(() =>
        readInspectedValue(
          screen.getByRole('article', {name: 'Cell sketch'}).getByRole('group', {name: 'Exports'}).element(),
          'ready'
        )
      )
      .toBe('true');
    const frame = screen.getByTitle('View of cell sketch');
    await userEvent.click(page.frameLocator(frame).getByText('Window widget ready'));
    const modifier = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? 'Meta' : 'Control';
    await userEvent.keyboard(`{${modifier}>}e{/${modifier}}`);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await expect
      .element(
        screen.getByRole('radiogroup', {name: 'Mode'}).getByRole('radio', {name: 'Edit', exact: true}),
        {timeout: SHORTCUT_RESPONSE_TIMEOUT_MS}
      )
      .toBeChecked();
    await expectViewFrameText(frame, 'Window widget kept the chord');
  },
  TEST_TIMEOUT_MS
);

test(
  'a sandbox sibling cannot forge a focused view shortcut',
  async () => {
    await resizeViewport(DESKTOP_WIDTH);
    const screen = await renderRunnablePage(FORGED_SHORTCUT_NOTEBOOK);
    await expect
      .poll(() =>
        readInspectedValue(
          screen.getByRole('article', {name: 'Cell sketch'}).getByRole('group', {name: 'Exports'}).element(),
          'ready'
        )
      )
      .toBe('true');
    const runtime = document.querySelector<HTMLIFrameElement>('iframe[title="Notebook runtime"]');
    if (runtime === null) {
      throw new Error('The actual runtime must publish the forged attempt.');
    }
    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    const delivered = new Promise<void>(resolve => {
      window.addEventListener(
        'message',
        event => {
          if (event.source === runtime.contentWindow && event.data?.type === 'shortcut-forgery-delivered') {
            resolve();
          }
        },
        {signal: controller.signal}
      );
    });
    const frame = screen.getByTitle('View of cell sketch');
    await userEvent.click(page.frameLocator(frame).getByRole('button', {name: 'Try forged chord'}));
    await delivered;
    await expect
      .element(screen.getByRole('radiogroup', {name: 'Mode'}).getByRole('radio', {name: 'Edit', exact: true}))
      .toBeChecked();
  },
  TEST_TIMEOUT_MS
);

test('a saved drawing covers the frame until both its live output and size arrive', async () => {
  const props = {
    cellName: 'sketch',
    sandboxOrigin: window.location.origin,
    pageText: {legend: [], readout: undefined, caption: undefined},
    completedRevision: 0,
    viewIdentity: 0,
    mode: 'read' as const,
    placeholder: 'loading' as const,
    sizing: [{fromWidth: 0, height: 120, slope: 0}],
    image: {
      url: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="240" height="120"%3E%3Crect width="240" height="120" fill="red"/%3E%3C/svg%3E',
      description: 'Two light sources'
    }
  };
  const screen = await render(<ViewFrame {...props} />);
  const image = screen.getByRole('img', {name: 'Two light sources'});
  await expect.element(image).toBeVisible();
  expect(screen.getByRole('status').query()).toBeNull();
  const height = image.element().getBoundingClientRect().height;
  expect(height).toBe(120);

  await screen.rerender(<ViewFrame {...props} completedRevision={1} />);
  await expect.element(image).toBeVisible();
  expect(image.element().getBoundingClientRect().height).toBe(height);
});

test('a saved drawing holds its box while the live view reports a smaller size before its run completes', async () => {
  const props = {
    cellName: 'sketch',
    sandboxOrigin: window.location.origin,
    pageText: {legend: [], readout: undefined, caption: undefined},
    completedRevision: 0,
    viewIdentity: 0,
    mode: 'read' as const,
    placeholder: 'loading' as const,
    sizing: [{fromWidth: 0, height: SAVED_VIEW_HEIGHT, slope: 0}],
    image: {
      url: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="240" height="120"%3E%3Crect width="240" height="120" fill="red"/%3E%3C/svg%3E',
      description: 'Two light sources'
    }
  };
  const screen = await render(<ViewFrame {...props} />);
  const image = screen.getByRole('img', {name: 'Two light sources'});
  await expect.element(image).toBeVisible();
  const figure = screen.container.querySelector('figure')!;
  const before = figure.getBoundingClientRect().height;
  const frame = screen.container.querySelector('iframe')!;

  // An empty view document reports its size while the cell's imports still load.
  await reportViewHeight(frame, EMPTY_VIEW_HEIGHT);
  await settleFrames();
  expect(image.element().getBoundingClientRect().height).toBe(SAVED_VIEW_HEIGHT);
  expect(figure.getBoundingClientRect().height).toBe(before);

  await screen.rerender(<ViewFrame {...props} completedRevision={1} />);
  await reportViewHeight(frame, SAVED_VIEW_HEIGHT);
  await expect.element(image).not.toBeInTheDocument();
  await expect.poll(() => figure.getBoundingClientRect().height).toBe(before);
});

test.each(['loading', 'run-hint'] as const)(
  'only a reader hears a live loading status for the %s placeholder',
  async placeholder => {
    const screen = await render(
      <ViewFrame
        cellName="sketch"
        sandboxOrigin={window.location.origin}
        pageText={{legend: [], readout: undefined, caption: undefined}}
        completedRevision={0}
        viewIdentity={0}
        mode={placeholder === 'run-hint' ? 'edit' : 'read'}
        placeholder={placeholder}
      />
    );
    expect(screen.getByRole('status').query() !== null).toBe(placeholder === 'loading');
  }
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
        pageText={{legend: [{ink: 'blue', label: 'water'}], readout: undefined, caption: undefined}}
        completedRevision={0}
        viewIdentity={0}
        mode="edit"
        placeholder="run-hint"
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
      .poll(() =>
        readInspectedValue(
          screen.getByRole('article', {name: 'Cell sketch'}).getByRole('group', {name: 'Exports'}).element(),
          'committed'
        )
      )
      .toBe('1');
    // A live legend message updates the displayed legend without another successful output commit.
    await userEvent.click(page.frameLocator(original).getByRole('button', {name: 'Update live legend'}));
    await expect
      .element(screen.getByRole('list', {name: 'Legend of cell sketch'}))
      .toHaveTextContent('Latest live legend');
    const originalFrame = original.element();
    const failedSource = source.replace('Original legend', 'Failed legend').replace("'blue'", "'orange'");
    // An edited cell is renamed without a run, so its prior view stays until a replacement commits.
    await replaceViewSource(
      'sketch',
      `${failedSource}\nthrow new Error('Replacement legend must not commit.');`
    );
    await userEvent.click(screen.getByRole('button', {name: 'sketch', exact: true}));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), 'renamed');
    await userEvent.keyboard('{Enter}');
    const previous = screen.getByTitle('Previous view of cell renamed');
    const legend = screen.getByRole('list', {name: 'Legend of cell renamed'});
    await pressRunAll();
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
      await pressRunAll();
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
      await pressRunAll();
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

/** @sideEffect Posts a height report from the same-origin view frame. */
async function reportViewHeight(frame: HTMLIFrameElement, height: number): Promise<void> {
  await vi.waitFor(() => {
    expect(frame.contentDocument?.URL).toBe(frame.src);
    expect(frame.contentDocument?.readyState).toBe('complete');
  });
  const delivered = new Promise(resolve => window.addEventListener('message', resolve, {once: true}));
  const document = frame.contentDocument!;
  const script = document.createElement('script');
  script.textContent = `parent.postMessage(${JSON.stringify({
    channel: 'typerion-runtime',
    type: 'view-size',
    width: frame.clientWidth,
    height,
    isPending: false
  })}, ${JSON.stringify(window.location.origin)})`;
  document.body.append(script);
  await delivered;
}

async function settleFrames(): Promise<void> {
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
