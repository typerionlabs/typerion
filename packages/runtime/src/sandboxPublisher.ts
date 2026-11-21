import {randomUUID} from 'node:crypto';
import {mkdir, readdir, rename, rm} from 'node:fs/promises';
import {basename, dirname, join, relative, resolve} from 'node:path';

import type {Plugin, Rolldown} from 'vite-plus';

/*
 * Types.
 */

type Publication = {
  readonly outputDir: string;
  readonly stageDir: string;
};

/*
 * Config.
 */

/** Build outside the live sandbox and publish complete files before their HTML entries. */
export function createSandboxPublisher(): Plugin {
  let publication: Publication | undefined;

  return {
    name: 'sandbox-publisher',
    apply: 'build',
    enforce: 'pre',
    applyToEnvironment(environment) {
      return environment.name === 'client' && !environment.config.isWorker;
    },
    configResolved(config) {
      if (config.isWorker || !config.environments.client.build.write) {
        return;
      }

      const build = config.environments.client.build;
      const output = readSingleOutput(build.rolldownOptions.output);
      const outputDir = resolve(config.root, output?.dir ?? build.outDir);
      const stageDir = join(dirname(outputDir), `.${basename(outputDir)}-stage-${randomUUID()}`);

      publication = {outputDir, stageDir};
      build.outDir = stageDir;
      build.emptyOutDir = true;
      config.build.outDir = stageDir;
      config.build.emptyOutDir = true;
      if (output?.dir !== undefined) {
        output.dir = stageDir;
      }
    },
    async buildStart() {
      if (publication === undefined) {
        return;
      }
      await mkdir(dirname(publication.stageDir), {recursive: true});
      await mkdir(publication.stageDir);
    },
    async buildEnd(error) {
      if (error && publication !== undefined) {
        await rm(publication.stageDir, {recursive: true, force: true});
      }
    },
    renderStart: {
      order: 'pre',
      handler(output) {
        if (publication !== undefined && resolve(output.dir ?? '') !== publication.stageDir) {
          throw new Error('Sandbox build output must remain in its staging directory');
        }
      }
    },
    writeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        if (publication === undefined) {
          return;
        }
        const files = await listFiles(publication.stageDir);
        try {
          await rename(publication.stageDir, publication.outputDir);
          return;
        } catch (error) {
          if (
            !checkHasCode(error, 'EEXIST') &&
            !checkHasCode(error, 'ENOTEMPTY') &&
            !checkHasCode(error, 'ENOTDIR')
          ) {
            throw error;
          }
        }

        const assets = files.filter(file => !file.endsWith('.html'));
        const pages = files.filter(file => file.endsWith('.html'));
        for (const file of [...assets, ...pages]) {
          const destination = join(publication.outputDir, file);
          await mkdir(dirname(destination), {recursive: true});
          await rename(join(publication.stageDir, file), destination);
        }
      }
    },
    async closeBundle() {
      if (publication !== undefined) {
        await rm(publication.stageDir, {recursive: true, force: true});
      }
    }
  };
}

/*
 * Helpers.
 */

function readSingleOutput(outputs: Rolldown.RolldownOptions['output']): Rolldown.OutputOptions | undefined {
  if (!Array.isArray(outputs)) {
    return outputs;
  }
  if (outputs.length !== 1) {
    throw new Error('Sandbox publication requires a single build output');
  }
  return outputs[0];
}

/** @sideEffect Reads emitted files without following links. */
async function listFiles(root: string, directory = root): Promise<string[]> {
  const entries = await readdir(directory, {withFileTypes: true});
  const files = await Promise.all(
    entries.map(async entry => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return listFiles(root, path);
      }
      if (!entry.isFile()) {
        throw new Error(`Sandbox build contains a non-file entry: ${path}`);
      }
      return [relative(root, path)];
    })
  );
  return files.flat();
}

function checkHasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}
