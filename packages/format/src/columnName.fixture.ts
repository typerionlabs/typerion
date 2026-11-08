import fc from 'fast-check';

/*
 * Constants.
 */

const FIRST_CODE_POINT = 0;
const FIRST_SURROGATE_CODE_POINT = 0xd800;
const LAST_SURROGATE_CODE_POINT = 0xdfff;
const LAST_UNICODE_CODE_POINT = 0x10ffff;
const MAX_COLUMN_NAME_LENGTH = 64;

const UNICODE_SCALAR = fc.oneof(
  fc.integer({min: FIRST_CODE_POINT, max: FIRST_SURROGATE_CODE_POINT - 1}),
  fc.integer({min: LAST_SURROGATE_CODE_POINT + 1, max: LAST_UNICODE_CODE_POINT})
);

export const COLUMN_NAME = fc
  .array(UNICODE_SCALAR, {maxLength: MAX_COLUMN_NAME_LENGTH})
  .map(points => String.fromCodePoint(...points));
