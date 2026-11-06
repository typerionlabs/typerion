import {createCdnClient} from '#/cdnClient.ts';
import {PROGRAM_ROOT} from '#/notebookProgram.ts';
import type {BaseFiles} from '#/notebookProgram.ts';
import {createTypeAcquisition} from '#/typeAcquisition.ts';
import type {TypeAcquisition} from '#/typeAcquisition.ts';
import type {TypeScriptCheck, TypeScriptChecker, TypeScriptSession} from '#/types/compile.ts';

/*
 * Types.
 */

/** The loaded compilers, which a caller passes to `buildNotebook` and never looks inside. */
export type CompileTools = {
  readonly [COMPILERS]: {
    /**
     * Checks a notebook's files, all of them open, and closes those of the notebook before. A session
     * caches the files it reads once, so a change to `base` starts a new one.
     */
    readonly checkTypeScript: (
      base: BaseFiles,
      files: ReadonlyMap<string, string>
    ) => Promise<TypeScriptCheck>;
    /**
     * The npm packages acquired so far, pinned to `lockedVersions`. A lock the acquisition can't serve
     * starts a new one, which reads its files from the shared cache, and so does a notebook that writes
     * a package the acquisition is too full to type, so one notebook's packages never crowd out another's.
     */
    readonly readTypeAcquisition: (
      lockedVersions: ReadonlyMap<string, string>,
      specifiers: readonly string[]
    ) => TypeAcquisition;
  };
};

/*
 * Constants.
 */

const COMPILERS = Symbol('compilers');

/**
 * One TypeScript session serves every build, so a build reparses only the files that changed since the
 * last. A crash ends the session, and the next build starts a new one. Acquired packages outlive builds
 * too, and every acquisition shares one cache of declaration files, so a file is fetched once.
 */
export function createCompileTools(checker: TypeScriptChecker, fetchFile: typeof fetch): CompileTools {
  let session: {readonly key: string; readonly session: TypeScriptSession} | undefined;
  const openFiles = new Map<string, string>();
  const cdn = createCdnClient(fetchFile);
  // `let` because a lock it can't serve replaces it.
  let acquisition = createTypeAcquisition(cdn);
  const checkTypeScript = async (
    base: BaseFiles,
    files: ReadonlyMap<string, string>
  ): Promise<TypeScriptCheck> => {
    if (session !== undefined && session.key !== base.key) {
      session.session.dispose();
      session = undefined;
      openFiles.clear();
    }
    const current = session?.session ?? checker.startSession(PROGRAM_ROOT, base.files);
    session = {key: base.key, session: current};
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
  const readTypeAcquisition = (
    lockedVersions: ReadonlyMap<string, string>,
    specifiers: readonly string[]
  ): TypeAcquisition => {
    if (!acquisition.checkFitsLock(lockedVersions) || acquisition.checkIsFullFor(specifiers)) {
      acquisition = createTypeAcquisition(cdn);
    }
    acquisition.pin(lockedVersions);
    return acquisition;
  };
  return {[COMPILERS]: {checkTypeScript, readTypeAcquisition}};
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
