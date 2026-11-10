import {inject} from 'vite-plus/test';

/*
 * Types.
 */

declare module 'vite-plus/test' {
  export interface ProvidedContext {
    readonly editorSandboxPort: number;
  }
}

/*
 * Constants.
 */

/** Where `globalSetup` serves the runtime's built sandbox pages. */
export const SANDBOX_PORT = inject('editorSandboxPort');
