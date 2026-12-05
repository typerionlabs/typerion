import '#/index.css';
import {act, useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {CellNameEditor} from '#/CellNameEditor.tsx';

/*
 * Tests.
 */

test('every menu-opened rename starts from the current name and clears a prior cancellation', async () => {
  const screen = await render(<Name />);
  await userEvent.click(screen.getByRole('button', {name: 'config', exact: true}));
  const field = screen.getByRole('textbox', {name: 'Cell name'});
  await userEvent.fill(field, 'fresh');
  await userEvent.keyboard('{Enter}');
  const heading = screen.getByRole('button', {name: 'fresh', exact: true});
  await vi.waitFor(() => expect(document.activeElement).toBe(heading.element()));

  await userEvent.click(screen.getByRole('button', {name: 'Rename from menu'}));
  await expect.element(field).toHaveValue('fresh');
  await userEvent.fill(field, 'discarded');
  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => expect(document.activeElement).toBe(heading.element()));

  await userEvent.click(screen.getByRole('button', {name: 'Rename from menu'}));
  await expect.element(field).toHaveValue('fresh');
  await userEvent.fill(field, 'kept-on-blur');
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  await expect.element(screen.getByRole('button', {name: 'kept-on-blur', exact: true})).toBeVisible();
});

test('a refused rename keeps the field open and focused', async () => {
  const screen = await render(<Name />);
  const heading = screen.getByRole('button', {name: 'config', exact: true});
  await userEvent.click(heading);
  const field = screen.getByRole('textbox', {name: 'Cell name'});
  await userEvent.fill(field, 'taken');
  await userEvent.keyboard('{Enter}');
  await expect.element(field).toHaveAttribute('aria-invalid', 'true');
  expect(document.activeElement).toBe(field.element());
});

test('Escape cancels a rename waiting for syntax without changing the heading', async () => {
  const ready = createDeferred<void>();
  const screen = await render(<Name waitForRename={ready.promise} />);
  await userEvent.click(screen.getByRole('button', {name: 'config', exact: true}));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), 'discarded');
  await userEvent.keyboard('{Enter}');
  await userEvent.keyboard('{Escape}');
  await act(async () => {
    ready.resolve();
    await ready.promise;
  });
  await expect.element(screen.getByRole('button', {name: 'config', exact: true})).toBeVisible();
});

/*
 * Helpers.
 */

function Name({waitForRename}: {readonly waitForRename?: Promise<void>}) {
  const [name, setName] = useState('config');
  const [isEditing, setIsEditing] = useState(false);
  return (
    <>
      <CellNameEditor
        name={name}
        isEditing={isEditing}
        onEditingChange={editing => setIsEditing(editing === 'open')}
        validate={typed => (typed === 'taken' ? 'Already taken.' : undefined)}
        onRename={async (typed, signal) => {
          if (waitForRename !== undefined) {
            await waitForRename;
          }
          if (signal.aborted) {
            return undefined;
          }
          if (typed === 'taken') {
            return 'Already taken.';
          }
          setName(typed);
          return undefined;
        }}
      />
      <button type="button" onClick={() => setIsEditing(true)}>
        Rename from menu
      </button>
      <button type="button">Elsewhere</button>
    </>
  );
}
