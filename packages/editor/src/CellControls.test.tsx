import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import type {ControlDescriptor} from '@typerionlabs/runtime';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {CellControls} from '#/CellControls.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {DESKTOP_WIDTH, resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: 'Knobs'
summary: ''
---

\`\`\`ts {#knobs}
import {choice, play} from 'typerion:input';

export const mode = choice({options: ['a', 'b'], value: 'a', label: 'Mode'});
export const clock = play({label: 'Clock'});
\`\`\`

\`\`\`ts {#reader}
import {clock, mode} from 'cell:knobs';

export const picked = mode.get();
export const seconds = Math.floor(clock.get());
\`\`\`
`;

/** One of each control the design system's glyphs and date pickers draw. */
const DRAWN_CONTROLS: readonly ControlDescriptor[] = [
  {
    kind: 'choice',
    id: 0,
    label: 'Transport',
    options: [
      {value: 'go', label: 'Go', icon: 'play'},
      {value: 'stop', label: 'Stop', icon: undefined}
    ],
    value: 'go'
  },
  {kind: 'play', id: 1, label: 'Clock', isPlaying: false},
  {
    kind: 'date',
    id: 2,
    label: 'Day',
    value: '2026-01-10',
    defaultValue: '2026-01-10',
    min: '2026-01-01',
    max: '2026-03-31'
  },
  {
    kind: 'dateRange',
    id: 3,
    label: 'Stay',
    value: ['2026-01-10', '2026-01-12'],
    defaultValue: ['2026-01-10', '2026-01-12'],
    min: undefined,
    max: undefined
  },
  {
    kind: 'datetime',
    id: 4,
    label: 'Launch',
    value: '2026-01-10T10:00',
    defaultValue: '2026-01-10T10:00',
    timeZone: 'UTC'
  }
];

/** The first check loads the checker, and the first run the sandbox, which outlasts the default. */
const LOAD_TIMEOUT_MS = 30_000;

const TEST_TIMEOUT_MS = 60_000;

const WORDS = `---
typerion: 1
title: 'Words'
summary: ''
---

\`\`\`ts {#words}
import {text} from 'typerion:input';

export const note = text({value: ''});
export const echoed = note.get();
\`\`\`
`;

const SCALAR_INPUTS = `---
typerion: 1
title: 'Typed values'
summary: ''
---

\`\`\`ts {#values}
import {date, number, text} from 'typerion:input';

export const mass = number({value: 2, min: 0});
export const note = text({value: 'hello'});
export const day = date({value: '2026-10-29'});
export const seen = \`mass \${mass.get()} note \${note.get()} day \${day.get().toISOString().slice(0, 10)}\`;
\`\`\`
`;

const KEY_BINDINGS_STORAGE_KEY = 'typerion:key-bindings';
const INPUT_NOTEBOOK_ID = 'input-parity';
const VIM_LITERAL = 'jk dd :w';

const READER_FILE_FALLBACK = 'No reader file yet.';
const READER_FILE_CONTENT = 'A note for milo: <sample> & 🛰';
const READER_FILE_NAME = 'notes.txt';

const READER_FILE_NOTEBOOK = `---
typerion: 1
title: Reader files
summary: ''
---

\`\`\`ts {#upload}
import {file} from 'typerion:input';

export const notes = file({accept: ['.txt'], label: 'Notes'});
export const contents = notes.isEmpty ? ${JSON.stringify(READER_FILE_FALLBACK)} : await notes.get().text();
export const length = contents.length;
\`\`\`

<!-- cell reader -->

\${cell.upload.contents}

\${cell.upload.length}
`;

/** Past the text control's settle, so what was typed has gone to the cell. */
const TEXT_SENT_MS = 400;

/** Long enough for a playing clock to pass its first second. */
const CLOCK_TIMEOUT_MS = 5000;

/*
 * Tests.
 */

test(
  'a control a cell draws sends a move to the runtime, and the cells that read it run again',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect
      .element(screen.getByText(/^No type errors · \d+ ms$/), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell knobs'}));
    const reader = screen.getByRole('region', {name: 'Output of cell reader'});
    await waitForText(reader, /picked"a"/, LOAD_TIMEOUT_MS);

    await userEvent.click(screen.getByRole('radio', {name: 'b'}), {force: true});

    await waitForText(reader, /picked"b"/, LOAD_TIMEOUT_MS);
  },
  TEST_TIMEOUT_MS
);

test(
  'a playing clock on screen ticks, so the cells that read it run again',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect
      .element(screen.getByText(/^No type errors · \d+ ms$/), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell knobs'}));
    const reader = screen.getByRole('region', {name: 'Output of cell reader'});
    await waitForText(reader, /seconds0/, LOAD_TIMEOUT_MS);

    await userEvent.click(screen.getByRole('button', {name: 'Play Clock'}));

    await waitForText(reader, /seconds[1-9]/, CLOCK_TIMEOUT_MS);
  },
  TEST_TIMEOUT_MS
);

test(
  'text typed while the cell that reads it runs keeps every letter, and the cell hears the whole of it',
  async () => {
    const screen = await renderRunnablePage(WORDS);
    await expect
      .element(screen.getByText(/^No type errors · \d+ ms$/), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell words'}));
    const field = screen.getByRole('textbox', {name: 'note'});
    await expect.element(field, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();

    await userEvent.type(field, 'hel');
    // Past the settle, so the cell hears "hel" and runs while the rest is typed.
    await new Promise(resolve => setTimeout(resolve, TEXT_SENT_MS));
    await userEvent.type(field, 'lo');
    await userEvent.tab();

    const output = screen.getByRole('region', {name: 'Output of cell words'});
    await waitForText(output, /echoed"hello"/, LOAD_TIMEOUT_MS);
    await expect.element(field).toHaveValue('hello');
  },
  TEST_TIMEOUT_MS
);

test(
  'a typed number, text and date reach their real cell, including the number bound and date reset',
  async () => {
    const screen = await renderRunnablePage(SCALAR_INPUTS);
    await expect
      .element(screen.getByText(/^No type errors · \d+ ms$/), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell values'}));
    const output = screen.getByRole('region', {name: 'Output of cell values'});
    await waitForText(output, /seen"mass 2 note hello day 2026-10-29"/, LOAD_TIMEOUT_MS);

    const mass = screen.getByRole('textbox', {name: 'mass, typed', exact: true});
    await userEvent.fill(mass, '-3');
    expect(parseFloat(getComputedStyle(mass.element()).outlineWidth)).toBeGreaterThan(0);
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    await waitForText(output, /seen"mass 0 note hello day 2026-10-29"/, LOAD_TIMEOUT_MS);
    expect(
      (await axe.run(screen.getByRole('group', {name: 'mass', exact: true}).element())).violations
    ).toEqual([]);
    await userEvent.fill(screen.getByRole('textbox', {name: 'note', exact: true}), 'hello there');
    await userEvent.tab();
    await waitForText(output, /seen"mass 0 note hello there day 2026-10-29"/, LOAD_TIMEOUT_MS);

    const day = screen.getByRole('group', {name: 'day', exact: true});
    await userEvent.click(day.getByRole('spinbutton', {name: /month/}));
    await userEvent.keyboard('1');
    await userEvent.click(day.getByRole('spinbutton', {name: /^day/}));
    await userEvent.keyboard('2');
    await userEvent.click(day.getByRole('spinbutton', {name: /year/}));
    await userEvent.keyboard('2027');
    await userEvent.tab();
    await waitForText(output, /seen"mass 0 note hello there day 2027-01-02"/, LOAD_TIMEOUT_MS);
    await userEvent.click(screen.getByRole('button', {name: 'Reset day', exact: true}));
    await waitForText(output, /seen"mass 0 note hello there day 2026-10-29"/, LOAD_TIMEOUT_MS);
  },
  TEST_TIMEOUT_MS
);

test(
  'Vim enabled through Settings leaves runtime text literal and delivers every character to its cell',
  async () => {
    const previous = localStorage.getItem(KEY_BINDINGS_STORAGE_KEY);
    onTestFinished(() => {
      if (previous === null) {
        localStorage.removeItem(KEY_BINDINGS_STORAGE_KEY);
      } else {
        localStorage.setItem(KEY_BINDINGS_STORAGE_KEY, previous);
      }
      window.dispatchEvent(new StorageEvent('storage', {key: KEY_BINDINGS_STORAGE_KEY, newValue: previous}));
    });
    localStorage.removeItem(KEY_BINDINGS_STORAGE_KEY);
    await resizeViewport(DESKTOP_WIDTH);
    const host = createMemoryHost({
      sandboxOrigin: `http://input-parity.localhost:${SANDBOX_PORT}`,
      notebooks: {[INPUT_NOTEBOOK_ID]: WORDS}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <AppShell currentId={INPUT_NOTEBOOK_ID}>
          <DraftPage id={INPUT_NOTEBOOK_ID} />
        </AppShell>
      </AppProvider>
    );
    await expect
      .element(screen.getByText(/^No type errors · \d+ ms$/), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell words'}));
    const field = screen.getByRole('textbox', {name: 'note'});
    await expect.element(field, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();

    const openSidebar = screen.getByRole('button', {name: 'Open sidebar', exact: true});
    if (openSidebar.query() !== null) {
      await userEvent.click(openSidebar);
    }
    await userEvent.click(screen.getByRole('button', {name: 'Settings', exact: true}));
    const settings = screen.getByRole('dialog', {name: 'Settings', exact: true});
    await userEvent.click(settings.getByText('Vim key bindings', {exact: true}));
    await expect.element(settings.getByRole('switch', {name: 'Vim key bindings', exact: true})).toBeChecked();
    await userEvent.click(settings.getByRole('button', {name: 'Done', exact: true}));
    await userEvent.click(screen.getByRole('textbox', {name: 'Source of cell words', exact: true}));
    await expect
      .poll(
        () => {
          const bar = document.querySelector<HTMLElement>('[data-vim-mode-bar]');
          return bar?.hidden === false ? bar.textContent : undefined;
        },
        {timeout: LOAD_TIMEOUT_MS}
      )
      .toContain('NORMAL');

    await userEvent.type(field, VIM_LITERAL);
    await userEvent.tab();
    await expect.element(field).toHaveValue(VIM_LITERAL);
    await waitForText(
      screen.getByRole('region', {name: 'Output of cell words'}),
      /echoed"jk dd :w"/,
      LOAD_TIMEOUT_MS
    );
  },
  TEST_TIMEOUT_MS
);

test(
  'reader-file: a native file choice replaces the fallback and updates downstream content and length',
  async () => {
    const screen = await renderRunnablePage(READER_FILE_NOTEBOOK);
    await expect
      .element(screen.getByText(/^No type errors · \d+ ms$/), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell upload'}));
    const reader = screen.getByRole('article', {name: 'Cell reader', exact: true});
    const readValues = () => {
      const prose = reader.element().querySelector('[data-text-prose]');
      if (prose === null) {
        throw new Error('The downstream reader has not rendered its live text.');
      }
      return [...prose.querySelectorAll('p')].map(paragraph => paragraph.textContent);
    };
    await expect
      .poll(readValues, {timeout: LOAD_TIMEOUT_MS})
      .toEqual([READER_FILE_FALLBACK, String(READER_FILE_FALLBACK.length)]);

    await expect.element(screen.getByText('Notes', {exact: true})).toBeVisible();
    const field = screen.getByLabelText('Notes', {exact: true});
    await expect.element(field).toBeEnabled();
    await userEvent.upload(field, new File([READER_FILE_CONTENT], READER_FILE_NAME, {type: 'text/plain'}));
    await expect.element(screen.getByText(READER_FILE_NAME, {exact: true})).toBeVisible();
    await expect
      .poll(readValues, {timeout: LOAD_TIMEOUT_MS})
      .toEqual([READER_FILE_CONTENT, String(READER_FILE_CONTENT.length)]);
  },
  TEST_TIMEOUT_MS
);

test('dates draw as date pickers, a clock as its glyphs, and an option with the icon its author named', async () => {
  const screen = await render(
    <CellControls cellName="knobs" controls={DRAWN_CONTROLS} onChange={() => undefined} />
  );

  for (const name of ['Day', 'Stay', 'Launch']) {
    await expect.element(screen.getByRole('group', {name, exact: true})).toBeVisible();
  }
  await expect.element(screen.getByText('Clock', {exact: true})).toBeVisible();
  const play = screen.getByRole('button', {name: 'Play Clock'});
  await expect.element(play).toBeVisible();
  expect(play.element().textContent).toBe('');
  expect(play.element().querySelector('svg')).not.toBeNull();
  expect(screen.getByRole('button', {name: 'Restart Clock'}).element().querySelector('svg')).not.toBeNull();
  const go = screen.getByRole('radio', {name: 'Go'}).element().closest('label');
  expect(go?.querySelector('svg')).not.toBeNull();
});

test('a chart date twin clips boundary days to the actual time extent', async () => {
  const extent = [Date.parse('2026-11-10T10:00:00Z'), Date.parse('2026-11-12T18:00:00Z')] as const;
  const control: ControlDescriptor = {
    kind: 'chartPick',
    id: 0,
    label: 'When',
    bindingId: 'time-chart',
    axes: [{kind: 'time', channel: 'x', title: 'When', extent, isDays: false}],
    value: [{kind: 'range', range: [Date.parse('2026-11-11T10:00:00Z'), Date.parse('2026-11-11T18:00:00Z')]}]
  };
  const onChange = vi.fn();
  const screen = await render(<CellControls cellName="chart" controls={[control]} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', {name: 'Calendar When'}));
  await userEvent.click(page.getByRole('button', {name: /November 10, 2026/}));
  await userEvent.click(page.getByRole('button', {name: /November 12, 2026/}));
  expect(onChange).toHaveBeenCalledWith(control.id, {
    bindingId: control.bindingId,
    pick: [{kind: 'range', range: extent}]
  });
});

test('a constant chart axis shows its value without an invalid slider', async () => {
  const control: ControlDescriptor = {
    kind: 'chartPick',
    id: 0,
    label: 'Constant',
    bindingId: 'constant',
    axes: [{kind: 'number', channel: 'x', title: 'Constant', extent: [5, 5]}],
    value: [{kind: 'all'}]
  };
  const screen = await render(
    <CellControls cellName="chart" controls={[control]} onChange={() => undefined} />
  );
  await expect.element(screen.getByLabelText('Constant')).toBeDisabled();
  await expect.element(screen.getByLabelText('Constant')).toHaveValue('5');
});

test.each([200, 201])('bounds categorical twins at %i options', async count => {
  const categories = Array.from({length: count}, (_, index) => `Kind ${index}`);
  const control: ControlDescriptor = {
    kind: 'chartPick',
    id: 0,
    label: 'Kind',
    bindingId: 'category-chart',
    axes: [{kind: 'category', channel: 'color', title: 'Kind', categories, isOrdered: false}],
    value: [{kind: 'all'}]
  };
  const screen = await render(
    <CellControls cellName="chart" controls={[control]} onChange={() => undefined} />
  );

  if (count === 200) {
    await expect.element(screen.getByRole('checkbox', {name: 'Kind 199', exact: true})).toBeVisible();
  } else {
    await expect.element(screen.getByRole('note')).toBeVisible();
    expect(screen.getByRole('checkbox').elements()).toHaveLength(0);
  }
});

/*
 * Helpers.
 */

/** Waits until `locator`'s text matches `pattern`, as the runtime's answers arrive. */
async function waitForText(locator: Locator, pattern: RegExp, timeout: number): Promise<void> {
  await vi.waitFor(() => expect(locator.element().textContent).toMatch(pattern), {timeout});
}
