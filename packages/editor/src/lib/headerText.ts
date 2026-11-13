/*
 * Constants.
 */

/** Equal capital-height boxes put different fonts on one baseline without changing their line height. */
export const HEADER_WORD = {
  display: 'block',
  '@supports (text-box: trim-both cap alphabetic)': {
    textBox: 'trim-both cap alphabetic',
    paddingTop: 'calc({spacing.cell.wordRoom} + {sizes.cellHeaderCap} - 1cap)',
    paddingBottom: 'cell.wordRoom',
    marginBlock: 'calc(({sizes.cellHeaderLine} - {sizes.cellHeaderCap}) / 2 - {spacing.cell.wordRoom})'
  }
} as const;

/** Preserve the chip's line height while centring its capitals rather than the font's invisible descent. */
export const CENTERED_CAPS = {
  display: 'block',
  '@supports (text-box: trim-both cap alphabetic)': {
    textBox: 'trim-both cap alphabetic',
    paddingBlock: 'calc(({sizes.cellHeaderLine} - 1cap) / 2)'
  }
} as const;
