import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Button} from '#/Button.tsx';
import {HYDRATING_ATTRIBUTE} from '#/hydratingMark.ts';
import {useIsHydrated} from '#/useIsHydrated.ts';

/*
 * Types.
 */

type ProbeProps = {mark: boolean};

/*
 * Tests.
 */

test('the server render is not hydrated, so the mark is set and a gated button is disabled', () => {
  const html = renderToString(<Probe mark />);

  expect(html).toContain(`${HYDRATING_ATTRIBUTE}=""`);
  expect(html).toMatch(/<button[^>]*disabled/);
});

test('after hydration the mark is cleared and the gated button is enabled', async () => {
  const container = document.createElement('div');
  container.innerHTML = renderToString(<Probe mark />);
  document.body.append(container);
  expect(container.querySelector(`[${HYDRATING_ATTRIBUTE}]`)).not.toBeNull();

  hydrateRoot(container, <Probe mark />);

  await expect.poll(() => container.querySelector(`[${HYDRATING_ATTRIBUTE}]`)).toBeNull();
  expect(container.querySelector('button')?.disabled).toBe(false);
  container.remove();
});

test('a client-only render is hydrated from the first paint', async () => {
  const screen = await render(<Probe mark={false} />);

  await expect.element(screen.getByRole('button', {name: 'Save'})).toBeEnabled();
});

/*
 * Helpers.
 */

function Probe({mark}: ProbeProps) {
  const isHydrated = useIsHydrated();
  const hydrating = mark ? {[HYDRATING_ATTRIBUTE]: isHydrated ? undefined : ''} : {};
  return (
    <div {...hydrating}>
      <Button isDisabled={!isHydrated}>Save</Button>
    </div>
  );
}
