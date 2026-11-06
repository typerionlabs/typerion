import {PROGRAM_ROOT, STATIC_FILES} from '#/notebookProgram.ts';
import type {TypeScriptCheck, TypeScriptChecker, TypeScriptSession} from '#/types/compile.ts';

/*
 * Types.
 */

/** The loaded compilers, which a caller passes to `buildNotebook` and never looks inside. */
export type CompileTools = {
  readonly [COMPILERS]: {
    /** Checks a notebook's files, all of them open, and closes those of the notebook before. */
    readonly checkTypeScript: (files: ReadonlyMap<string, string>) => Promise<TypeScriptCheck>;
  };
};

/*
 * Constants.
 */

const COMPILERS = Symbol('compilers');

/**
 * One TypeScript session serves every build, so a build reparses only the files that changed since the
 * last. A crash ends the session, and the next build starts a new one.
 */
export function createCompileTools(checker: TypeScriptChecker): CompileTools {
  let session: TypeScriptSession | undefined;
  const openFiles = new Map<string, string>();
  const checkTypeScript = async (files: ReadonlyMap<string, string>): Promise<TypeScriptCheck> => {
    const current = session ?? checker.startSession(PROGRAM_ROOT, STATIC_FILES);
    session = current;
    try {
      syncOpenFiles(current, openFiles, files);
      return await current.check([...files.keys()]);
    } catch (error) {
      disposeCrashed(current);
      session = undefined;
      openFiles.clear();
      throw error;
    }
  };
  return {[COMPILERS]: {checkTypeScript}};
}

/*
 * Helpers.
 */

export function readCompilers(tools: CompileTools): CompileTools[typeof COMPILERS] {
  return tools[COMPILERS];
}

/** @sideEffect Opens, changes and closes `session`'s files. */
function syncOpenFiles(
  session: TypeScriptSession,
  openFiles: Map<string, string>,
  files: ReadonlyMap<string, string>
): void {
  for (const path of [...openFiles.keys()].filter(path => !files.has(path))) {
    session.close(path);
    openFiles.delete(path);
  }
  for (const [path, text] of files) {
    const openText = openFiles.get(path);
    if (openText === undefined) {
      session.open(path, text);
    } else if (openText !== text) {
      session.change(path, text);
    }
    openFiles.set(path, text);
  }
}

/** A crashed session throws on every later call, its disposal included, which adds nothing to the crash. */
function disposeCrashed(session: TypeScriptSession): void {
  try {
    session.dispose();
  } catch {
    return;
  }
}
