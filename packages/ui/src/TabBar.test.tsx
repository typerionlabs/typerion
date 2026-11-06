import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {renderOnServer} from '#/hydration.fixture.tsx';
import {TabBar} from '#/TabBar.tsx';
import type {Tab} from '#/TabBar.tsx';

/*
 * Constants.
 */

const EDITORS: readonly Tab<string>[] = [
  {value: 'typescript', label: 'TypeScript', panel: <p>Script editor</p>},
  {value: 'html', label: 'HTML', panel: <p>Markup editor</p>, problemCount: 2},
  {value: 'css', label: 'CSS', panel: <p>Style editor</p>}
];

/*
 * Tests.
 */

test('a tab shows its own panel alone, and the arrow keys move to the next', async () => {
  const screen = await render(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" />);

  await expect.element(screen.getByText('Script editor')).toBeVisible();
  await expect.element(screen.getByText('Markup editor')).not.toBeVisible();

  await userEvent.click(screen.getByText('CSS', {exact: true}));
  await expect.element(screen.getByText('Style editor')).toBeVisible();
  await expect.element(screen.getByText('Script editor')).not.toBeVisible();

  await userEvent.keyboard('{ArrowLeft}');
  await expect.element(screen.getByText('Markup editor')).toBeVisible();
});

test("each panel is named by its tab, and a tab's problems are said in words", async () => {
  const tabs = EDITORS.map(tab => (tab.value === 'css' ? {...tab, problemCount: 1} : tab));
  const screen = await render(<TabBar label="Editors" tabs={tabs} defaultValue="typescript" />);

  await userEvent.click(screen.getByText('CSS', {exact: true}));

  await expect.element(screen.getByRole('group', {name: 'CSS'})).toHaveTextContent('Style editor');
  await expect.element(screen.getByRole('radio', {name: 'HTML 2 problems'})).toBeInTheDocument();
  await expect.element(screen.getByRole('radio', {name: 'CSS 1 problem'})).toBeChecked();
});

test('a tab chosen before the page hydrates stays chosen, its panel showing', async () => {
  const server = renderOnServer(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" />);

  await userEvent.click(page.getByText('CSS', {exact: true}));
  await expect.element(page.getByText('Style editor')).toBeVisible();
  await server.hydrate();

  await expect.element(page.getByRole('radio', {name: 'CSS'})).toBeChecked();
  await expect.element(page.getByText('Style editor')).toBeVisible();
});

test('a bar with more tabs than it can show says so', async () => {
  const many = Array.from({length: 7}, (_, index) => ({
    value: `${index}`,
    label: `Tab ${index}`,
    panel: undefined
  }));

  await expect(render(<TabBar label="Editors" tabs={many} defaultValue="0" />)).rejects.toThrow(
    'The tabs "Editors" have 7 tabs, past the 6 a bar shows.'
  );
});
