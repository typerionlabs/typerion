import '#/index.css';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {ArticleProse} from '#/ArticleProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';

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

test('publishes matching metadata when Preview prepares a changed source', async () => {
  const prepared = await renderTextTemplate('Old text [@old].');
  const source = 'New text [@paper].';
  const onTemplateChange = vi.fn<(template: PreparedTextTemplate | undefined) => void>();
  const screen = await render(
    <ArticleProse source={source} prepared={prepared} onTemplateChange={onTemplateChange} />
  );
  await expect.poll(() => onTemplateChange.mock.calls.at(-1)?.[0]?.source).toBe(source);
  expect(onTemplateChange.mock.calls.at(-1)?.[0]?.marks).toMatchObject([
    {kind: 'citation', citation: {key: 'paper'}}
  ]);
  expect(screen.container.textContent).not.toContain('Old text');
});
