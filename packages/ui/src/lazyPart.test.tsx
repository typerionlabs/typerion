import {Component, useState} from 'react';
import type {ReactNode} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {createLazyPart, useLazyPart} from '#/lazyPart.ts';
import type {LazyPart} from '#/lazyPart.ts';

/*
 * Tests.
 */

test('a failed load keeps the stand-in, out of any error boundary, and the next want loads again', async () => {
  const loads = {count: 0};
  const part = createLazyPart(async () => {
    loads.count += 1;
    if (loads.count === 1) {
      throw new Error('The chunk is gone.');
    }
    return Arrived;
  });
  const screen = await render(
    <Boundary>
      <Wanting part={part} />
    </Boundary>
  );
  await expect.poll(() => loads.count).toBe(1);
  await expect.element(screen.getByText('At rest')).toBeVisible();

  await userEvent.click(screen.getByRole('button', {name: 'Want'}));

  await expect.element(screen.getByText('Arrived')).toBeVisible();
  expect(screen.container.textContent).not.toContain('Broken');
  expect(loads.count).toBe(2);
});

test('a part loaded since mount draws on the render that wants it, with no render of its stand-in', async () => {
  const part = createLazyPart(async () => Arrived);
  const renders: string[] = [];
  const screen = await render(<WantedLater part={part} renders={renders} />);
  await part.load();

  await userEvent.click(screen.getByRole('button', {name: 'Want'}));

  await expect.element(screen.getByText('Arrived')).toBeVisible();
  expect(renders).not.toContain('wanted, at rest');
});

/*
 * Helpers.
 */

function Wanting({part}: {part: LazyPart<typeof Arrived>}) {
  const [isWanted, setIsWanted] = useState(true);
  const {loaded: Part} = useLazyPart(part, isWanted, () => setIsWanted(false));
  return (
    <>
      <button type="button" onClick={() => setIsWanted(true)}>
        Want
      </button>
      {Part === undefined ? <span>At rest</span> : <Part />}
    </>
  );
}

/** Records each render's state, so a render that drew the stand-in while wanted shows. */
function WantedLater({part, renders}: {part: LazyPart<typeof Arrived>; renders: string[]}) {
  const [isWanted, setIsWanted] = useState(false);
  const {loaded: Part} = useLazyPart(part, isWanted, () => setIsWanted(false));
  renders.push(`${isWanted ? 'wanted' : 'unwanted'}, ${Part === undefined ? 'at rest' : 'arrived'}`);
  return (
    <>
      <button type="button" onClick={() => setIsWanted(true)}>
        Want
      </button>
      {Part === undefined ? <span>At rest</span> : <Part />}
    </>
  );
}

function Arrived() {
  return <span>Arrived</span>;
}

/** Says so when anything below it throws, as a cell's output boundary would. */
class Boundary extends Component<{children: ReactNode}, {hasFailed: boolean}> {
  override state = {hasFailed: false};

  static getDerivedStateFromError(): {hasFailed: boolean} {
    return {hasFailed: true};
  }

  override render(): ReactNode {
    return this.state.hasFailed ? <span>Broken</span> : this.props.children;
  }
}
