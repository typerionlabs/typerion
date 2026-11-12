/*
 * The page that runs a notebook in the browser: a minimal host for Typerion's runtime, with no app
 * around it. It frames the sandbox's runtime page on its own origin, as the app does, gives each view
 * cell its view frame, and keeps what each cell did on `window` for the CLI to read.
 */

import {computeFrameUrl, computeViewFrameName, createRuntimeHost, FRAME_SANDBOX} from '@typerionlabs/runtime';
import type {FileAnswer, RunCell, RuntimeMessage} from '@typerionlabs/runtime';

import {toRunEvent} from '#/runEvents.ts';
import type {RunWindow} from '#/runEvents.ts';

/*
 * Constants.
 */

const THEME = 'light';

/** Why every file the lock lists is refused, until the command reads a notebook's own files. */
const COMMAND_READS_NO_FILES = "This command doesn't read a notebook's files yet.";

/*
 * Script.
 */

const page = window as Window & RunWindow;
page.typerionEvents = [];
page.typerionDone = false;
page.typerionRun = run => {
  mountViewFrames(run.cells, run.sandboxOrigin);
  // The run's id, which every result names, is known once the run is sent.
  const sent: {runId?: number} = {};
  const host = createRuntimeHost(
    createFrame(undefined),
    run.sandboxOrigin,
    message => keepMessage(message, sent.runId),
    {theme: THEME, separation: 'host', readDataFile: refuseFile}
  );
  // A cell off screen starts still, so every cell runs as if in view.
  for (const cell of run.cells) {
    host.setVisible(cell.name, true);
  }
  sent.runId = host.run(run.cells, new Map(run.moduleUrlByPackage), {files: run.files});
};

/*
 * Helpers.
 */

function refuseFile(): Promise<FileAnswer> {
  return Promise.resolve({kind: 'refused', message: COMMAND_READS_NO_FILES});
}

/** @sideEffect Appends a sandboxed frame to the page. */
function createFrame(name: string | undefined): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', FRAME_SANDBOX);
  if (name !== undefined) {
    frame.name = name;
  }
  document.body.append(frame);
  return frame;
}

/** @sideEffect Appends a view frame for each cell that owns a view, which the runtime finds by name. */
function mountViewFrames(cells: readonly RunCell[], sandboxOrigin: string): void {
  for (const cell of cells) {
    if ('viewShell' in cell && cell.viewShell !== undefined) {
      const frame = createFrame(computeViewFrameName(cell.name));
      frame.src = computeFrameUrl('view', sandboxOrigin, {appOrigin: window.location.origin, theme: THEME});
    }
  }
}

/** @sideEffect Keeps the message's event on `window`, and marks the run done when `runId` finishes. */
function keepMessage(message: RuntimeMessage, runId: number | undefined): void {
  const event = toRunEvent(message);
  if (event !== undefined) {
    page.typerionEvents?.push(event);
  }
  if (message.type === 'run-finished' && message.runId === runId) {
    page.typerionDone = true;
  }
}
