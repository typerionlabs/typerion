/*
 * The built sandbox pages, for a server to serve on the sandbox origin. Node only. The server fills
 * each configured page's tag at serve time and sends the frame-ancestors policy with every page.
 */

import {fileURLToPath} from 'node:url';

export {CONFIGURED_PAGE_PATHS, computeFrameAncestors, fillSandboxConfig} from '#/sandboxConfig.ts';
export type {SandboxConfig} from '#/sandboxConfig.ts';

/** Where `build` writes the pages, their scripts and the chart font, each at the path it is served at. */
export const SANDBOX_DIR = fileURLToPath(new URL('../dist/sandbox/', import.meta.url));
