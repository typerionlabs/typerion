import '#/index.css';
import type {PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {ArticleProse} from '#/ArticleProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Tests.
 */

test('replaces a last-good diagram with its current failure in a reader', async () => {
  const screen = await render(<ArticleProse source={'```dot\ndigraph { a -> b }\n```'} />);
  await expect.element(screen.getByRole('img', {name: 'Graphviz diagram'})).toBeVisible();
  await screen.rerender(<ArticleProse source={'```dot\ndigraph { a -> }\n```'} />);
  await expect.element(screen.getByRole('status')).toBeVisible();
  await expect.element(screen.getByRole('img', {name: 'Graphviz diagram'})).not.toBeInTheDocument();
}, 30_000);

test('rejects supplied metadata from another source and publishes the actual displayed template', async () => {
  const wrong = await renderTextTemplate('Wrong notebook [@wrong].');
  const source = 'Right notebook [@paper].';
  const notified = vi.fn<(template: PreparedTextTemplate | undefined) => void>();
  const screen = await render(<ArticleProse source={source} prepared={wrong} onTemplateChange={notified} />);
  await vi.waitFor(() => expect(notified.mock.calls.at(-1)?.[0]?.source).toBe(source));
  const current = notified.mock.calls.at(-1)?.[0];
  expect(
    notified.mock.calls.every(([template]) => template === undefined || template.source === source)
  ).toBe(true);
  expect(current?.source).toBe(source);
  expect(current?.marks).toMatchObject([{kind: 'citation', citation: {key: 'paper'}}]);
  expect(screen.container.textContent).not.toContain('Wrong notebook');
  expect(screen.container.querySelector('[data-stale="true"]')).toBeNull();
});
