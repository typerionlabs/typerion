import {createCdnClient} from '#/cdnClient.ts';
import {BUILT_IN_MODULES_PATH, computeBaseFiles, PROGRAM_ROOT} from '#/notebookProgram.ts';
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
    /** Checks imports in an isolated session without acquiring packages or changing language requests. */
    readonly checkImportDiscovery: (files: ReadonlyMap<string, string>) => Promise<TypeScriptCheck>;
    /**
     * The npm packages acquired so far, pinned to `lockedVersions`. A lock the acquisition can't serve
     * starts a new one, which reads its files from the shared cache, and so does a notebook that writes
     * a package the acquisition is too full to type, so one notebook's packages never crowd out another's.
     */
    readonly readTypeAcquisition: (
      lockedVersions: ReadonlyMap<string, string>,
      specifiers: readonly string[]
    ) => TypeAcquisition;
    /** Asks the session the last check left, so a language request fetches nothing. */
    readonly askTypeScript: <T>(
      computeFiles: (openFiles: ReadonlyMap<string, string>) => ReadonlyMap<string, string>,
      ask: (session: TypeScriptSession, files: ReadonlyMap<string, string>) => T
    ) => T;
  };
};

/*
 * Constants.
 */

const COMPILERS = Symbol('compilers');

/**
 * One TypeScript session serves every build, while import discovery lazily keeps a separate session so
 * it never replaces the program language requests read. Crashes end only their own session. Acquired
 * packages outlive builds, and every acquisition shares one cache of declaration files.
 */
export function createCompileTools(checker: TypeScriptChecker, fetchFile: typeof fetch): CompileTools {
  let session: {readonly key: string; readonly session: TypeScriptSession} | undefined;
  const openFiles = new Map<string, string>();
  // `let` because a crash replaces the discovery session.
  let discoverySession: TypeScriptSession | undefined;
  const discoveryFiles = new Map<string, string>();
  const cdn = createCdnClient(fetchFile);
  // `let` because a lock it can't serve replaces it.
  let acquisition = createTypeAcquisition(cdn);
  const readSession = (base: BaseFiles): TypeScriptSession => {
    if (session !== undefined && session.key !== base.key) {
      session.session.dispose();
      session = undefined;
      openFiles.clear();
    }
    const current = session?.session ?? checker.startSession(PROGRAM_ROOT, base.files);
    session = {key: base.key, session: current};
    return current;
  };
  /** A request the session couldn't serve leaves it as it was. Only a crash ends it. */
  const dropCrashed = (current: TypeScriptSession): void => {
    if (!current.hasCrashed()) {
      return;
    }
    disposeCrashed(current);
    if (session?.session === current) {
      session = undefined;
      openFiles.clear();
    }
  };
  const checkTypeScript = async (
    base: BaseFiles,
    files: ReadonlyMap<string, string>
  ): Promise<TypeScriptCheck> => {
    const current = readSession(base);
    try {
      syncOpenFiles(current, openFiles, files);
      return await current.check(computeCheckPaths(files));
    } catch (error) {
      dropCrashed(current);
      throw error;
    }
  };
  const checkImportDiscovery = async (files: ReadonlyMap<string, string>): Promise<TypeScriptCheck> => {
    const current =
      discoverySession ??
      checker.startSession(
        PROGRAM_ROOT,
        computeBaseFiles({packages: new Map(), declarationFiles: new Map(), revision: ''}, '').files
      );
    discoverySession = current;
    try {
      syncOpenFiles(current, discoveryFiles, files);
      return await current.check(computeCheckPaths(files));
    } catch (error) {
      if (current.hasCrashed()) {
        disposeCrashed(current);
        discoverySession = undefined;
        discoveryFiles.clear();
      }
      throw error;
    }
  };
  const askTypeScript = <T>(
    computeFiles: (open: ReadonlyMap<string, string>) => ReadonlyMap<string, string>,
    ask: (current: TypeScriptSession, files: ReadonlyMap<string, string>) => T
  ): T => {
    const current =
      session?.session ??
      readSession(
        computeBaseFiles({
          packages: acquisition.getPackages(),
          declarationFiles: acquisition.getFiles(),
          revision: acquisition.getRevision()
        })
      );
    const files = computeFiles(openFiles);
    try {
      syncOpenFiles(current, openFiles, files);
      return ask(current, files);
    } catch (error) {
      dropCrashed(current);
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
  return {[COMPILERS]: {checkTypeScript, checkImportDiscovery, readTypeAcquisition, askTypeScript}};
}

/*
 * Helpers.
 */

export function readCompilers(tools: CompileTools): CompileTools[typeof COMPILERS] {
  return tools[COMPILERS];
}

/** An empty notebook still checks its real base declarations and project diagnostics. */
function computeCheckPaths(files: ReadonlyMap<string, string>): readonly string[] {
  return files.size === 0 ? [BUILT_IN_MODULES_PATH] : [...files.keys()];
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
