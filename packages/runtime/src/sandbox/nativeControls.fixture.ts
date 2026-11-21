import {readCellResult} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import {createControls} from '#/sandbox/controls.ts';
import {makeControl} from '#/sandbox/controlSession.ts';
import type {NativeValueControl} from '#/schemas/controls.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Helpers.
 */

export function readFinished(
  runtime: Runtime,
  cellName: string
): Extract<RuntimeMessage, {readonly type: 'cell-finished'}> {
  const result = runtime.messages.findLast(message => readCellResult(message)?.name === cellName);
  if (result?.type !== 'cell-finished') {
    throw new Error(`The cell did not finish: ${JSON.stringify(result)}`);
  }
  return result;
}

export function readError(runtime: Runtime, cellName: string): string {
  const result = runtime.messages.findLast(message => readCellResult(message)?.name === cellName);
  if (result?.type !== 'cell-failed') {
    throw new Error(`The cell did not fail: ${JSON.stringify(result)}`);
  }
  return result.error;
}

/** A TypeScript control made outside any cell, as a native body's is replayed. */
export function makeTypeScriptControl(
  kind: NativeValueControl['kind'],
  options: Record<string, unknown>
): unknown {
  const controls = createControls({
    claim: () => ({id: 0, starts: [], readIsBodyOpen: () => true}),
    add: () => undefined
  });
  return (makeControl(controls, kind, options) as {readonly get: () => unknown}).get();
}

/** TypeScript's refusal of `options`, which a native language's control must refuse in the same words. */
export function readRefusal(kind: NativeValueControl['kind'], options: Record<string, unknown>): string {
  try {
    makeTypeScriptControl(kind, options);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error(`TypeScript accepted ${kind} options the test expects it to refuse.`);
}
