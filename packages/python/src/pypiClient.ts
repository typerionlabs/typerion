import ky from 'ky';
import type {KyInstance} from 'ky';
import * as v from 'valibot';

import {PythonPackageError} from '#/packageErrors.ts';
import type {PythonPackagePin, PythonProjectFinder, PythonWheel} from '#/types/packages.ts';

const PYPI_ORIGIN = 'https://pypi.org';
const SHA256_PATTERN = /^[a-f\d]{64}$/i;
const PURE_WHEEL_PATTERN = /-none-any\.whl$/;
const MISSING_STATUSES: ReadonlySet<number> = new Set([404, 410]);

const releaseSchema = v.object({
  info: v.object({version: v.pipe(v.string(), v.nonEmpty())}),
  urls: v.array(
    v.object({
      filename: v.pipe(v.string(), v.nonEmpty()),
      url: v.pipe(
        v.string(),
        v.url(),
        v.check(value => {
          try {
            const url = new URL(value);
            return url.protocol === 'https:' && url.username === '' && url.password === '';
          } catch {
            return false;
          }
        }, 'Expected an HTTPS artifact URL without credentials.')
      ),
      packagetype: v.pipe(v.string(), v.nonEmpty()),
      digests: v.object({sha256: v.pipe(v.string(), v.regex(SHA256_PATTERN))})
    })
  )
});

/** @sideEffect The returned client requests fixed PyPI releases and wheel bytes without retries. */
export function createPypiClient(fetchFile: typeof fetch) {
  const client = ky.create({fetch: fetchFile, throwHttpErrors: false, retry: 0});
  return {
    locate: (name: string, pin: PythonPackagePin): Promise<PythonWheel> => locate(client, name, pin),
    download: (wheel: PythonWheel): Promise<Uint8Array<ArrayBuffer>> => download(client, wheel)
  };
}

/**
 * Finds the PyPI project an import names, at its newest release's pure-Python wheel, for a notebook
 * to pin on first use. Each module is asked once a session, except after PyPI couldn't be reached.
 * @sideEffect The returned finder requests PyPI's newest release metadata.
 */
export function createPythonProjectFinder(fetchFile: typeof fetch): PythonProjectFinder {
  const client = ky.create({fetch: fetchFile, throwHttpErrors: false, retry: 0});
  const found = new Map<string, Promise<PythonWheel>>();
  return module => {
    const known = found.get(module);
    if (known !== undefined) {
      return known;
    }
    const pending = findNewest(client, module).catch((cause: unknown) => {
      if (cause instanceof PythonPackageError && cause.code === 'network') {
        found.delete(module);
      }
      throw cause;
    });
    found.set(module, pending);
    return pending;
  };
}

/**
 * The newest release's pure-Python wheel of the project named like `module`. A release with none can't
 * run in the browser, and older releases aren't searched.
 * @sideEffect Requests PyPI's project metadata.
 */
async function findNewest(client: KyInstance, module: string): Promise<PythonWheel> {
  const unreachable = `PyPI could not be reached for \`${module}\`.`;
  const response = await client
    .get(`${PYPI_ORIGIN}/pypi/${encodeURIComponent(module)}/json`)
    .catch((cause: unknown) => {
      throw new PythonPackageError('network', unreachable, {cause});
    });
  if (MISSING_STATUSES.has(response.status)) {
    throw new PythonPackageError(
      'missing-project',
      `\`${module}\` is not a Pyodide package or a PyPI project.`
    );
  }
  if (!response.ok) {
    throw new PythonPackageError('network', unreachable);
  }
  const parsed = v.safeParse(releaseSchema, await readMetadata(response, module));
  if (!parsed.success) {
    throw new PythonPackageError(
      'invalid-metadata',
      `PyPI returned invalid release metadata for ${module}.`,
      {
        cause: parsed.issues
      }
    );
  }
  const {info, urls} = parsed.output;
  const wheel = urls.find(
    file => file.packagetype === 'bdist_wheel' && PURE_WHEEL_PATTERN.test(file.filename)
  );
  if (wheel === undefined) {
    throw new PythonPackageError(
      'unsupported-wheel',
      `\`${module}\` ${info.version} has no pure-Python wheel on PyPI, so it cannot run in the browser.`
    );
  }
  return {name: module, version: info.version, sha256: wheel.digests.sha256.toLowerCase(), url: wheel.url};
}

/** @sideEffect Requests the locked release, never a project's latest release. */
async function locate(client: KyInstance, name: string, pin: PythonPackagePin): Promise<PythonWheel> {
  const label = `${name}@${pin.version}`;
  if (!SHA256_PATTERN.test(pin.sha256)) {
    throw new PythonPackageError('integrity', `The lock for ${label} has an invalid SHA-256 digest.`);
  }
  const url = `${PYPI_ORIGIN}/pypi/${encodeURIComponent(name)}/${encodeURIComponent(pin.version)}/json`;
  const response = await request(client, url, label);
  if (MISSING_STATUSES.has(response.status)) {
    throw new PythonPackageError('missing-release', `PyPI has no release ${label}.`);
  }
  checkResponse(response, label);
  const metadata = await readMetadata(response, label);
  const parsed = v.safeParse(releaseSchema, metadata);
  if (!parsed.success) {
    throw new PythonPackageError('invalid-metadata', `PyPI returned invalid release metadata for ${label}.`, {
      cause: parsed.issues
    });
  }
  const release = parsed.output;
  if (release.info.version !== pin.version) {
    throw new PythonPackageError(
      'invalid-metadata',
      `PyPI returned version ${release.info.version} instead of the locked release ${label}.`
    );
  }
  if (release.urls.length === 0) {
    throw new PythonPackageError('unsupported-wheel', `PyPI has no wheel artifacts for ${label}.`);
  }
  const artifact = release.urls.find(file => file.digests.sha256.toLowerCase() === pin.sha256.toLowerCase());
  if (artifact === undefined) {
    throw new PythonPackageError('integrity', `No artifact for ${label} matches its locked SHA-256 digest.`);
  }
  if (artifact.packagetype !== 'bdist_wheel' || !PURE_WHEEL_PATTERN.test(artifact.filename)) {
    throw new PythonPackageError(
      'unsupported-wheel',
      `The locked artifact ${artifact.filename} for ${label} is not a platform-independent Python wheel.`
    );
  }
  return {name, version: pin.version, sha256: pin.sha256.toLowerCase(), url: artifact.url};
}

async function readMetadata(response: Response, label: string): Promise<unknown> {
  try {
    return await response.json();
  } catch (cause) {
    throw new PythonPackageError('invalid-metadata', `PyPI returned unreadable JSON for ${label}.`, {cause});
  }
}

/** @sideEffect Downloads a wheel without retaining another binary copy. */
async function download(client: KyInstance, wheel: PythonWheel): Promise<Uint8Array<ArrayBuffer>> {
  const label = `${wheel.name}@${wheel.version}`;
  const response = await request(client, wheel.url, label);
  checkResponse(response, label);
  try {
    return new Uint8Array(await response.arrayBuffer());
  } catch (cause) {
    throw new PythonPackageError('network', `Could not download the wheel for ${label}.`, {cause});
  }
}

/** @sideEffect Performs one request. Retries belong to the caller. */
async function request(client: KyInstance, url: string, label: string): Promise<Response> {
  try {
    return await client.get(url);
  } catch (cause) {
    throw new PythonPackageError('network', `Could not reach PyPI for ${label}.`, {cause});
  }
}

function checkResponse(response: Response, label: string): void {
  if (!response.ok) {
    throw new PythonPackageError('network', `PyPI answered HTTP ${response.status} for ${label}.`);
  }
}
