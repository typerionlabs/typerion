import {Component, Suspense, useState} from 'react';
import type {ComponentType, ReactNode} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {LATE_CODE_FAILED_EVENT} from '#/lateCode.ts';
import {createDrawnPart, createLazyPart, useLazyPart, useNeededPart} from '#/lazyPart.ts';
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

test('a needed part that fails says so, closes what asked, and loads on the next press', async () => {
  const loads = {count: 0};
  const part = createLazyPart(async () => {
    loads.count += 1;
    if (loads.count === 1) {
      throw new Error('The chunk is gone.');
    }
    return Arrived;
  });
  const reports = {count: 0};
  const hear = (): void => {
    reports.count += 1;
  };
  window.addEventListener(LATE_CODE_FAILED_EVENT, hear);
  onTestFinished(() => window.removeEventListener(LATE_CODE_FAILED_EVENT, hear));
  const screen = await render(
    <Boundary>
      <Pressed part={part} />
    </Boundary>
  );

  await userEvent.click(screen.getByRole('button', {name: 'Open'}));

  await expect.poll(() => reports.count).toBe(1);
  await expect.element(screen.getByText('Closed')).toBeVisible();
  expect(screen.container.textContent).not.toContain('Broken');

  await userEvent.click(screen.getByRole('button', {name: 'Open'}));

  await expect.element(screen.getByText('Arrived')).toBeVisible();
  expect(loads.count).toBe(2);
  expect(reports.count).toBe(1);
});

test('a drawn part that fails draws nothing, says so, and the next mount draws it', async () => {
  const loads = {count: 0};
  const Drawn = createDrawnPart(async () => {
    loads.count += 1;
    if (loads.count === 1) {
      throw new Error('The chunk is gone.');
    }
    return Arrived;
  });
  const reports = {count: 0};
  const hear = (): void => {
    reports.count += 1;
  };
  window.addEventListener(LATE_CODE_FAILED_EVENT, hear);
  onTestFinished(() => window.removeEventListener(LATE_CODE_FAILED_EVENT, hear));
  const screen = await render(
    <Boundary>
      <Remounting Drawn={Drawn} />
    </Boundary>
  );

  await expect.poll(() => reports.count).toBe(1);
  await expect.element(screen.getByText('Beside it')).toBeVisible();
  expect(screen.container.textContent).not.toContain('Broken');
  expect(screen.container.textContent).not.toContain('Arrived');

  await userEvent.click(screen.getByRole('button', {name: 'Draw again'}));

  await expect.element(screen.getByText('Arrived')).toBeVisible();
  expect(loads.count).toBe(2);
  expect(reports.count).toBe(1);
});

/*
 * Helpers.
 */

/** A drawn part beside other content, which a press draws as a new mount. */
function Remounting({Drawn}: {Drawn: ComponentType}) {
  const [mount, setMount] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setMount(count => count + 1)}>
        Draw again
      </button>
      <span>Beside it</span>
      <Suspense>
        <Drawn key={mount} />
      </Suspense>
    </>
  );
}

/** A part each press asks for, as a menu's trigger does, which a failure closes. */
function Pressed({part}: {part: LazyPart<typeof Arrived>}) {
  const [presses, setPresses] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const {loaded: Part} = useNeededPart(part, isOpen, {attempt: presses, onFailed: () => setIsOpen(false)});
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPresses(count => count + 1);
          setIsOpen(true);
        }}
      >
        Open
      </button>
      {isOpen ? undefined : <span>Closed</span>}
      {Part === undefined ? undefined : <Part />}
    </>
  );
}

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
