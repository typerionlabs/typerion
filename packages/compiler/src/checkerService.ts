import {buildNotebook} from '#/buildNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import type {CheckerPort, CheckerRequest} from '#/types/checker.ts';
import type {DependencyResolution, DependencyResolver} from '#/types/compile.ts';

/**
 * Answers the page's checks from inside the worker. The compilers load on the first check, and a load
 * that failed is tried again on the next, so a dropped connection doesn't end checking for the page.
 * `loadTools` gets the way to tell the page a check is still making progress.
 * @sideEffect Listens on `port`, and loads the compilers once a check arrives.
 */
export function serveNotebookChecker(
  port: CheckerPort,
  loadTools: (reportProgress: () => void) => Promise<CompileTools>
): void {
  const reportProgress = (): void => {
    port.postMessage({kind: 'progress'});
  };
  // `let` because a failed load is dropped, so the next check loads again.
  let tools: Promise<CompileTools> | undefined;
  const readTools = (): Promise<CompileTools> => {
    if (tools !== undefined) {
      return tools;
    }
    const loading = loadTools(reportProgress);
    tools = loading;
    loading.catch(() => {
      if (tools === loading) {
        tools = undefined;
      }
    });
    return loading;
  };
  const resolvers = new Map<number, (resolution: DependencyResolution) => void>();
  // `let` because each question to the page takes the next id.
  let nextResolveId = 0;
  const resolve: DependencyResolver = specifier => {
    const id = nextResolveId;
    nextResolveId += 1;
    port.postMessage({kind: 'resolve', id, specifier});
    return new Promise(settle => resolvers.set(id, settle));
  };
  const check = async (request: Extract<CheckerRequest, {kind: 'check'}>): Promise<void> => {
    try {
      const result = await buildNotebook(await readTools(), request.notebook, resolve);
      port.postMessage({kind: 'checked', id: request.id, result});
    } catch (error) {
      port.postMessage({kind: 'crashed', id: request.id, message: describeError(error)});
    }
  };
  port.addEventListener('message', ({data}) => {
    if (data.kind === 'check') {
      void check(data);
      return;
    }
    resolvers.get(data.id)?.(data.resolution);
    resolvers.delete(data.id);
  });
}

/*
 * Helpers.
 */

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
