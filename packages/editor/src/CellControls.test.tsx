import '#/index.css';
import {expect, test, vi} from 'vitest';
import {userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {renderRunnablePage} from '#/runtimePage.fixture.tsx';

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
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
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
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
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
    await expect.element(screen.getByText('No type errors'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Run cell words'}));
    const field = screen.getByLabelText('note');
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

/*
 * Helpers.
 */

/** Waits until `locator`'s text matches `pattern`, as the runtime's answers arrive. */
async function waitForText(locator: Locator, pattern: RegExp, timeout: number): Promise<void> {
  await vi.waitFor(() => expect(locator.element().textContent).toMatch(pattern), {timeout});
}
