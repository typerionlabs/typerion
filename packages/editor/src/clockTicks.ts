/*
 * A clock moves by the time between the frames the browser draws, and only while it plays where a reader
 * can see it, so a notebook out of sight costs nothing.
 */

import type {RuntimeHost} from '@typerionlabs/runtime';

import type {NotebookRun} from '#/runStates.ts';

/*
 * Helpers.
 */

/**
 * Whether a cell on screen draws a clock that's playing. Before the first look, every cell counts. A
 * failed cell keeps its controls drawn, but its clock stopped with it.
 */
export function checkIsClockPlaying(
  run: NotebookRun,
  cellsOnScreen: ReadonlySet<string> | undefined
): boolean {
  return [...run.cells].some(
    ([cellName, cell]) =>
      cell.status !== 'failed' &&
      (cellsOnScreen === undefined || cellsOnScreen.has(cellName)) &&
      cell.controls.some(control => control.kind === 'play' && control.isPlaying)
  );
}

/**
 * Ticks the runtime on each frame the browser draws, by the time since the last. Returns how to stop.
 * @sideEffect Requests animation frames.
 */
export function startTicking(runtime: RuntimeHost): () => void {
  const clock = {last: performance.now(), frame: 0};
  const onFrame = (now: number): void => {
    runtime.tick(now - clock.last);
    clock.last = now;
    clock.frame = requestAnimationFrame(onFrame);
  };
  clock.frame = requestAnimationFrame(onFrame);
  return () => cancelAnimationFrame(clock.frame);
}
