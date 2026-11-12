import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {NotebookHero} from '#/NotebookHero.tsx';

/*
 * Tests.
 */

test.each(['Title', 'Description'])(
  'Escape restores the exact %s before a trailing-space draft blurs',
  async label => {
    const changes = vi.fn();
    const original = 'Original  text ';
    const screen = await render(<Hero initial={original} onChange={changes} />);
    const field = screen.getByRole('textbox', {name: label, exact: true});
    await expect.element(field).not.toHaveAttribute('readonly');
    await userEvent.fill(field, 'Changed text ');
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(document.activeElement).not.toBe(field.element()));
    await expect.element(field).toHaveValue(original);
    expect(changes.mock.calls.at(-1)?.[0]).toBe(original);
    expect(changes.mock.calls.map(call => call[0])).not.toContain('Changed text');
  }
);

test('an over-limit paste keeps its fitting prefix without deleting the existing suffix', async () => {
  const screen = await render(<Hero initial="start END" onChange={() => undefined} />);
  const field = screen.getByRole('textbox', {name: 'Title', exact: true});
  await expect.element(field).not.toHaveAttribute('readonly');
  await userEvent.fill(field, `start ${'x'.repeat(130)}END`);
  await expect.element(field).toHaveValue(`start ${'x'.repeat(111)}END`);
  const descriptionId = field.element().getAttribute('aria-describedby');
  expect(document.getElementById(descriptionId ?? '')?.textContent).toBe('120/120');
});

test('Enter during composition keeps the field focused', async () => {
  const screen = await render(<Hero initial="Title" onChange={() => undefined} />);
  const field = screen.getByRole('textbox', {name: 'Title', exact: true});
  await expect.element(field).not.toHaveAttribute('readonly');
  await userEvent.click(field);
  field
    .element()
    .dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', isComposing: true, bubbles: true}));
  expect(document.activeElement).toBe(field.element());
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement).not.toBe(field.element());
});

test('font loading refits a hero field after its metrics change', async () => {
  const screen = await render(<Hero initial="Title" onChange={() => undefined} />);
  const field = screen.getByRole('textbox', {name: 'Title', exact: true}).element() as HTMLTextAreaElement;
  const height = field.scrollHeight + 100;
  Object.defineProperty(field, 'scrollHeight', {configurable: true, value: height});
  const expected = `${height + field.offsetHeight - field.clientHeight}px`;
  document.fonts.dispatchEvent(new Event('loadingdone'));
  await vi.waitFor(() => expect(field.style.height).toBe(expected));
});

test('resizing the page refits wrapped text without another edit', async () => {
  await page.viewport(900, 900);
  const screen = await render(<Hero initial={'Wide words '.repeat(10)} onChange={() => undefined} />);
  const field = screen.getByRole('textbox', {name: 'Title', exact: true}).element() as HTMLTextAreaElement;
  await vi.waitFor(() => expect(field.clientWidth).toBeGreaterThan(390));
  await vi.waitFor(() => expect(field.style.height).not.toBe(''));
  const wideHeight = field.offsetHeight;
  await page.viewport(390, 844);
  await vi.waitFor(() => expect(field.offsetHeight).toBeGreaterThan(wideHeight));
  expect(field.clientHeight).toBeGreaterThanOrEqual(field.scrollHeight);
});

test('a title and description set from outside the fields replace what they show', async () => {
  const hero = (title: string, summary: string) => (
    <NotebookHero title={title} summary={summary} onTitleChange={vi.fn()} onSummaryChange={vi.fn()} />
  );
  const screen = await render(hero('Opened', 'As opened'));

  await screen.rerender(hero('Installed', 'As installed'));

  await expect.element(screen.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue('Installed');
  await expect
    .element(screen.getByRole('textbox', {name: 'Description', exact: true}))
    .toHaveValue('As installed');
});

/*
 * Helpers.
 */

function Hero({initial, onChange}: {initial: string; onChange: (value: string) => void}) {
  const [title, setTitle] = useState(initial);
  const [summary, setSummary] = useState(initial);
  return (
    <NotebookHero
      title={title}
      summary={summary}
      onTitleChange={value => {
        setTitle(value);
        onChange(value);
      }}
      onSummaryChange={value => {
        setSummary(value);
        onChange(value);
      }}
    />
  );
}
