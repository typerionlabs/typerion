import {describeDataPathProblem, findDataPathCollision} from '#/dataPath.ts';
import {createPinsSchema} from '#/schemas/pins.ts';

/*
 * Constants.
 */

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

const DATA_NOT_TABLE =
  'The lock\'s `data` is a table of file paths and their SHA-256s, such as `"data/stars.csv" = "<64 hex digits>"`.';

/*
 * Schemas.
 */

/** The lock's `[data]` table: each file's path to its SHA-256. */
export const notebookDataPinsSchema = createPinsSchema(DATA_NOT_TABLE, findDataPinsProblem);

/*
 * Helpers.
 */

/** The first problem in source order: a path, then its hash, then a case collision. */
function findDataPinsProblem(pins: Record<string, unknown>): string | undefined {
  const paths = Object.getOwnPropertyNames(pins);
  for (const path of paths) {
    const pathProblem = describeDataPathProblem(path);
    if (pathProblem !== undefined) {
      return pathProblem;
    }
    const sha256: unknown = Reflect.get(pins, path);
    if (typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256)) {
      return `\`${path}\` needs its SHA-256 as 64 lowercase hex digits.`;
    }
  }
  return findDataPathCollision(paths);
}
