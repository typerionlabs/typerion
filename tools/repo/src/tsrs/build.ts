/*
 * `bun run tsrs:build`: builds the tsrs WebAssembly checker from a pinned release, with the compiler's
 * `language-service.patch` applied, and vendors the module and its JavaScript host into
 * `packages/compiler/src/vendor/tsrs`. The build is reproducible: the same release, patch, Rust and
 * binaryen give the same bytes, so the vendored files are exactly what this script writes.
 *
 * usage: bun run tsrs:build [--check]
 *   --check  builds into a temporary directory and fails when any vendored file differs from the build.
 * needs: git, node, rustup with the toolchain the release pins and its wasm32-wasip1 target, and
 *        binaryen's wasm-opt at `WASM_OPT_VERSION` (brew install binaryen). It installs nothing: a missing
 *        tool fails with the command that adds it.
 *
 * The artifacts are committed so the repo builds without a Rust toolchain. To update them, bump `TSRS_TAG`
 * and re-run. When the patch no longer applies, rebase it onto the new release.
 *
 * `language-service.patch` adds a language service session to the wasm module and its JavaScript host, for
 * the editor's hover, completions, signature help, go to definition, find references, quick fixes and
 * rename, and a check that emits on the kept program. Upstream's wasm build exposes only one-shot tsc runs.
 */

import {copyFile, mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {$, which} from 'bun';

import {REPO_ROOT} from '#/devTasks.ts';
import {parseTsrsArgs} from '#/tsrs/tsrsArgs.ts';
import type {TsrsBuildMode} from '#/tsrs/tsrsArgs.ts';
import {computeDifferingFiles, parseToolchainChannel, parseWasmOptVersion} from '#/tsrs/tsrsFacts.ts';

/*
 * Constants.
 */

const TSRS_REPO = 'https://github.com/oxc-project/tsrs.git';
const TSRS_TAG = 'v0.23.0';

/** Another binaryen optimizes differently, so the module's bytes would change with it. */
const WASM_OPT_VERSION = '133';

const WASM_OPT = 'wasm-opt';
const REQUIRED_TOOLS = ['git', 'node', 'rustup', WASM_OPT];
const WASM_TARGET = 'wasm32-wasip1';
const VENDORED_FILES = ['COMMIT', 'LICENSE', 'LICENSES', 'NOTICE', 'core.d.ts', 'core.js', 'tsrs.wasm'];

/** The files the release's `npm/tsrs-wasm` package ships that the build vendors beside the module. */
const HOST_FILES = ['core.js', 'core.d.ts'];

const PATCH_PATH = join(REPO_ROOT, 'packages/compiler/scripts/tsrs/language-service.patch');
const RUST_LICENSES = join(REPO_ROOT, 'packages/compiler/scripts/rust-licenses.sh');

/** Upstream license texts for linked crates whose archives ship none, as `<name>-<version>`. */
const LICENSE_OVERRIDES = join(REPO_ROOT, 'packages/compiler/scripts/tsrs/licenses');

/** The release's own sources ported from Go carry Go's license, which its NOTICE leaves out. */
const GO_LICENSE = 'licenses/Go-LICENSE';

const LICENSES_HEADER = [
  'Licenses of the Go-derived sources, Rust crates, standard library and C library linked into tsrs.wasm',
  '',
  'Each crate is the crates.io release of that name and version. Crates from the',
  'source repository, named in COMMIT, are covered by the LICENSE and NOTICE beside this file.',
  '',
  ''
].join('\n');

const VENDOR_DIR = join(REPO_ROOT, 'packages/compiler/src/vendor/tsrs');

const EXIT_FAILED = 1;
const EXIT_BAD_USAGE = 2;

/*
 * Script.
 */

let mode: TsrsBuildMode;
try {
  mode = parseTsrsArgs(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.error('usage: bun run tsrs:build [--check]');
  process.exit(EXIT_BAD_USAGE);
}

const workDir = await mkdtemp(join(tmpdir(), 'tsrs-build-'));
// Ctrl+C and a termination signal skip `finally`, so they remove the directory themselves.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void rm(workDir, {recursive: true, force: true}).finally(() => process.exit(EXIT_FAILED));
  });
}

let exitCode = 0;
try {
  exitCode = await build(mode, workDir);
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  exitCode = EXIT_FAILED;
} finally {
  await rm(workDir, {recursive: true, force: true});
}
process.exit(exitCode);

/*
 * Helpers.
 */

/**
 * Builds tsrs, then vendors it or compares it with the vendored files, and returns the exit code.
 * @sideEffect Clones the release, runs its build, and in `vendor` mode writes `VENDOR_DIR`.
 * @throws When a tool or the Rust toolchain is missing, or a command fails.
 */
async function build(buildMode: TsrsBuildMode, tempDir: string): Promise<number> {
  requireTools();
  await requireWasmOptVersion();

  const cloneDir = join(tempDir, 'tsrs');
  await $`git clone --quiet --filter=blob:none --branch ${TSRS_TAG} ${TSRS_REPO} ${cloneDir}`.quiet();
  await $`git -C ${cloneDir} apply ${PATCH_PATH}`;
  await requireRustTarget(cloneDir);

  const outDir = buildMode === 'vendor' ? VENDOR_DIR : join(tempDir, 'out');
  await buildInto(cloneDir, outDir);
  if (buildMode === 'vendor') {
    console.log(`vendored tsrs ${TSRS_TAG} into ${VENDOR_DIR}`);
    return 0;
  }
  return await compareWithVendored(outDir);
}

/**
 * Builds the module in `cloneDir` and collects the vendored files in `outDir`.
 * @sideEffect Writes `outDir`.
 */
async function buildInto(cloneDir: string, outDir: string): Promise<void> {
  await mkdir(outDir, {recursive: true});
  // cargo finds the workspace from the current directory, so the build runs inside the clone.
  await $`tools/wasm/build.sh`.cwd(cloneDir).env({...process.env, OUT: join(outDir, 'tsrs.wasm')});

  for (const file of HOST_FILES) {
    await copyFile(join(cloneDir, 'npm/tsrs-wasm', file), join(outDir, file));
  }
  await copyFile(join(cloneDir, 'LICENSE'), join(outDir, 'LICENSE'));
  await copyFile(join(cloneDir, 'NOTICE'), join(outDir, 'NOTICE'));
  const goLicense = await readFile(join(cloneDir, GO_LICENSE), 'utf8');
  const crateLicenses =
    await $`bash ${RUST_LICENSES} ${cloneDir} tsrs_wasm ${WASM_TARGET} ${LICENSE_OVERRIDES}`.text();
  await Bun.write(
    join(outDir, 'LICENSES'),
    `${LICENSES_HEADER}# go ${TSRS_TAG} (BSD-3-Clause)\n\n## ${GO_LICENSE}\n\n${goLicense}\n\n${crateLicenses}`
  );
  await Bun.write(join(outDir, 'COMMIT'), await $`git -C ${cloneDir} rev-parse HEAD`.text());
}

/**
 * The exit code for `outDir`'s fresh build against the vendored files.
 * @sideEffect Prints each differing file, or the match.
 */
async function compareWithVendored(outDir: string): Promise<number> {
  const differing = computeDifferingFiles(
    VENDORED_FILES,
    await readFiles(outDir),
    await readFiles(VENDOR_DIR)
  );
  for (const file of differing) {
    console.error(`differs from a fresh build: ${file}`);
  }
  if (differing.length > 0) {
    return EXIT_FAILED;
  }
  console.log(`the vendored tsrs matches a fresh build of ${TSRS_TAG}`);
  return 0;
}

/** @throws When a required tool is not on `PATH`. */
function requireTools(): void {
  for (const tool of REQUIRED_TOOLS) {
    if (which(tool) === null) {
      throw new Error(`${tool} is not on PATH.`);
    }
  }
}

/** @throws When `wasm-opt` is not at `WASM_OPT_VERSION`. */
async function requireWasmOptVersion(): Promise<void> {
  const version = parseWasmOptVersion(await $`${WASM_OPT} --version`.text());
  if (version !== WASM_OPT_VERSION) {
    throw new Error(
      `wasm-opt is version ${version ?? 'unknown'}, and a byte-exact build needs ${WASM_OPT_VERSION}.`
    );
  }
}

/**
 * The release pins its Rust version in `rust-toolchain.toml`, and the build needs that toolchain's wasm
 * target.
 * @throws When the pinned toolchain or its target is not installed, with the command that adds it.
 */
async function requireRustTarget(cloneDir: string): Promise<void> {
  const channel = parseToolchainChannel(await readFile(join(cloneDir, 'rust-toolchain.toml'), 'utf8'));
  if (channel === undefined) {
    throw new Error('the release’s rust-toolchain.toml pins no channel.');
  }
  const installed = await $`rustup target list --installed --toolchain ${channel}`.nothrow().quiet().text();
  if (!installed.split('\n').includes(WASM_TARGET)) {
    throw new Error(
      `Rust ${channel} with ${WASM_TARGET} is missing. Add it with: rustup toolchain install --profile minimal ${channel} && rustup target add ${WASM_TARGET} --toolchain ${channel}`
    );
  }
}

/** The vendored files in `dir` by name. A missing file is left out. */
async function readFiles(dir: string): Promise<ReadonlyMap<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  for (const name of VENDORED_FILES) {
    const file = Bun.file(join(dir, name));
    if (await file.exists()) {
      files.set(name, await file.bytes());
    }
  }
  return files;
}
