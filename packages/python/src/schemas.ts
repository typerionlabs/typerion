import * as v from 'valibot';

import type {PythonPackageEnvironment} from '#/types/packages.ts';

/** Keeps the existing transport limits at the consuming trust boundary. */
export function createPythonPackageEnvironmentSchema(
  maximumPackages: number,
  maximumTextLength: number
): v.GenericSchema<unknown, PythonPackageEnvironment> {
  const text = v.pipe(v.string(), v.nonEmpty(), v.maxLength(maximumTextLength));
  const packageName = v.pipe(text, v.regex(/^[a-z\d]+(?:-[a-z\d]+)*$/));
  const list = v.custom<unknown[]>(
    value => Array.isArray(value) && value.length <= maximumPackages,
    `A run can pin at most ${maximumPackages} Python packages or module providers.`
  );
  const pin = {
    name: packageName,
    version: text,
    sha256: v.pipe(v.string(), v.regex(/^[a-f\d]{64}$/))
  };
  const url = v.pipe(
    text,
    v.url(),
    v.check(value => {
      const parsed = URL.parse(value);
      return (
        parsed !== null && parsed.protocol === 'https:' && parsed.username === '' && parsed.password === ''
      );
    }, 'A locked wheel uses an HTTPS URL without credentials.')
  );
  return v.strictObject({
    wheels: v.pipe(list, v.array(v.strictObject({...pin, url}))),
    pyodide: v.pipe(list, v.array(v.strictObject(pin))),
    modules: v.pipe(list, v.array(v.strictObject({module: text, packageName})))
  });
}
