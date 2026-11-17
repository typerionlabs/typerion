/*
 * What a host serves on the shared runtime files origin, for a server to find. Node only. The host
 * serves the built page from `RUNTIME_FILES_DIR`, its config tag filled with `fillSandboxConfig` and
 * its policy from `computeSandboxPolicy`, and each of `RUNTIME_FILES` at its served path, downloaded
 * from its URL and checked with `checkHasPinnedHash`.
 */

export {RUNTIME_FILES_PAGE_PATH} from '#/frames.ts';
export {RUNTIME_FILES_DIR} from '#/pages.ts';
export {checkHasPinnedHash, RUNTIME_FILES} from '#/runtimeFiles.ts';
export type {RuntimeFile} from '#/runtimeFiles.ts';
