/*
 * One run of a notebook file's source, from check to report: problems stop it before any browser
 * starts, and otherwise its cells run against the sandbox served on loopback.
 */

import type {CompileTools} from '@typerionlabs/compiler';
import type {ImportResolver} from '@typerionlabs/compiler/check';

import {prepareRun} from '#/prepareRun.ts';
import {runInBrowser} from '#/runInBrowser.ts';
import {computeProblemsReport, computeRunReport} from '#/runReport.ts';
import type {RunReport} from '#/runReport.ts';
import {serveRun} from '#/serveRun.ts';

/*
 * Types.
 */

/** Where a run's files sit and how long it may take. Nothing here comes from the environment. */
export type RunOptions = {
  readonly notebook: string;
  readonly tools: CompileTools;
  readonly resolve: ImportResolver;
  /** The built host page, `host.html` and `host.js`. */
  readonly hostDir: string;
  /** The runtime's built sandbox pages. */
  readonly sandboxDir: string;
  /** The browser profile the runs share, which keeps packages cached between them. */
  readonly profileDir: string;
  readonly timeoutMs: number;
};

/*
 * Constants.
 */

export const EXIT_CLEAN = 0;
const EXIT_PROBLEMS = 1;
export const EXIT_UNRUN = 2;

/*
 * Helpers.
 */

/**
 * The report of a run of `source`, and what the check couldn't cover.
 * @sideEffect Builds the notebook, serves two loopback ports and starts a browser while it runs.
 * @throws `MissingBrowserError` when no browser is installed, or when the host or sandbox isn't built.
 */
export async function runNotebook(
  source: string,
  options: RunOptions
): Promise<{readonly report: RunReport; readonly notices: readonly string[]}> {
  const prepared = await prepareRun(options.tools, source, options.resolve);
  if (prepared.kind === 'problems') {
    return {report: computeProblemsReport(options.notebook, prepared.problems), notices: prepared.notices};
  }
  const servers = await serveRun(options.hostDir, options.sandboxDir);
  const started = performance.now();
  try {
    const {events, isTimedOut, refusedHosts} = await runInBrowser(
      `${servers.hostOrigin}/host.html`,
      {
        sandboxOrigin: servers.sandboxOrigin,
        cells: prepared.cells,
        moduleUrlByPackage: prepared.moduleUrlByPackage,
        files: prepared.files
      },
      {timeoutMs: options.timeoutMs, profileDir: options.profileDir}
    );
    const report = computeRunReport({
      notebook: options.notebook,
      problems: prepared.problems,
      cells: prepared.reported,
      events,
      durationMs: Math.round(performance.now() - started),
      isTimedOut,
      refusedHosts
    });
    return {report, notices: prepared.notices};
  } finally {
    await servers.close();
  }
}

/** 0 when every cell finished, 1 when the notebook has an error or a cell didn't finish. */
export function computeExitCode(report: RunReport): number {
  return report.ok ? EXIT_CLEAN : EXIT_PROBLEMS;
}
