# Fonts

The web fonts the app, reader pages and charts load. All are subsets without hinting, made with
fontTools' `pyftsubset`.

| Family           | Role                       | Files                                                      |
| ---------------- | -------------------------- | ---------------------------------------------------------- |
| Michroma         | Display and the wordmark   | `michroma-latin-400.woff2`                                 |
| Typerion Sans    | Body text, and chart faces | `typerion-sans-latin-{400,600}.woff2` and `.woff` (charts) |
| Ioskeley Mono NL | Code                       | `ioskeley-mono-nl-latin-{400,600}.woff2`                   |

## Making a subset

```sh
U="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0370-03FF,U+2000-206F,U+2070-209F,U+20AC,U+2122,U+2190-21FF,U+2200-22FF,U+2318,U+25B8,U+25BE"
pyftsubset <original>.woff2 --unicodes="$U" --layout-features+=tnum --flavor=woff2 --no-hinting --output-file=<subset>.woff2
```

The range covers Latin-1, Greek, punctuation, superscripts and subscripts, arrows, math operators and
the few symbols the site uses. A character outside it falls back to the system font.

Each family's subset draws fewer characters than the range. `FILE_CHARACTERS` in
`src/theme/fontFaces.ts` lists what each file really draws, and `fontFaces.test.ts` checks every file's
`cmap` against it. Update both together after a new subset.

## Michroma and Typerion Sans

Michroma lacks many symbols, Greek among them. It draws `%`, `°`, `¢`, `€`, `¼`, `½` and `¾` as other
text, such as `%` as "o/o". Its face's `unicode-range` leaves those out, and the display stack's
`Michroma Supplement` family draws them from the Typerion Sans files the page already loads, or from
Typerion Sans's own system fallbacks.

Typerion Sans is Nebula Sans with the family names in its `name` table changed. The SIL Open Font
License forbids a modified version from using its Reserved Font Names, Nebula and Source. The copyright
notice is kept. `LICENSE-NebulaSans.txt` and `OFL-Michroma.txt` apply.

The chart `.woff` faces have the same glyphs and advance widths as the page subset, and share the
family name Typerion Sans across weights. WOFF lets Matplotlib's fontTools read them without an extra
Brotli package. `LICENSE-NebulaSans.txt` covers them too.

## Code font

`ioskeley-mono-nl-latin-{400,600}.woff2` are the Normal-width Regular and SemiBold faces from
[Ioskeley Mono v2.2.0](https://github.com/ahatem/IoskeleyMono/releases/tag/v2.2.0). The NL family has
no programming ligatures. `OFL-IoskeleyMono.txt` keeps the upstream copyright and the SIL Open Font
License 1.1. It declares no Reserved Font Name.

The release's web archive holds Standard, not NL. These files come from `IoskeleyMono-NL.zip`, under
`Normal/Unhinted/`, made with fontTools 4.69.1 and Brotli 1.2.1. Apply the range and flags above to each
original TTF:

```sh
pyftsubset Normal/Unhinted/IoskeleyMonoNL-Regular.ttf --unicodes="$U" --layout-features+=tnum --flavor=woff2 --no-hinting --output-file=ioskeley-mono-nl-latin-400.woff2
pyftsubset Normal/Unhinted/IoskeleyMonoNL-SemiBold.ttf --unicodes="$U" --layout-features+=tnum --flavor=woff2 --no-hinting --output-file=ioskeley-mono-nl-latin-600.woff2
```

| Weight | Original TTF bytes | Full WOFF2 bytes | Subset WOFF2 bytes |
| ------ | ------------------ | ---------------- | ------------------ |
| 400    | 1,309,636          | 305,028          | 28,276             |
| 600    | 1,304,888          | 303,284          | 28,152             |

The recipe keeps ordinary shaping and glyph closure. Digits are tabular at both weights, and the
family needs no separate `tnum` substitution. Missing characters use the system stack. Charts keep
their own fonts.

**Fallback metrics.** Ioskeley's advance is 600/1000 em at both weights. The fallback scales Menlo's
1233/2048 em and Courier New's 1229/2048 em to that advance with `size-adjust`. Liberation Mono shares
Courier New's advance. Android's Droid Sans Mono also measures 1229/2048 em and supplies both fallback
weights from its regular face. These local faces need no network request.

Both web faces set the same vertical metrics as their fallbacks, which avoids rounding differences
between platforms. The body font's fallback calculation divides vertical overrides by the scale. The
target is Ioskeley's OS/2 ascent 965, descent −285 and zero line gap.

The font tests compare normal line boxes and wrapped code. The app's layout-stability test compares
code blocks and real editors at desktop and phone widths, including doubled text size. Native text
rounding allows up to 0.5 CSS px of line-width drift. Wrapping, line heights and the next cell's
position stay the same.

## First-paint geometry

The page preloads Michroma 400, Typerion Sans 400 and 600, and Ioskeley Mono NL 400.

- Code appears in the opening view of articles and drafts. Preloading the regular code face starts the
  small subset before CSS discovers that text. The 600 code face loads only when used.
- The semibold body face belongs to the first screen's controls, including a restored draft's title.
  Preloading it keeps the title and its chevron from changing width while WebKit prepares the face.
- Every font request is non-blocking and uses `font-display: optional`. A late face leaves the painted
  fallback in place.

The Capsize-derived proportional fallbacks in `src/theme/fontFaces.ts` match average advances and
vertical metrics, not every word's width. No single scale can match every heading.

App roots register these files with React DOM's `preload` API, not router head links. React keeps the
resource links through hydration. Recreating a font preload can revalidate a face already in use and
briefly select its fallback, which changes a text control's width even though the face was preloaded.

## Wordmark

`Wordmark` owns the mark and the uppercase text together. Its `compact`, `title` and `notice` variants
use the existing type scale. Callers wrap it in a link when the brand leads somewhere. Every size
reserves its final text width, even if a stylesheet refresh selects the face again.

`sizes.wordmark` is Michroma's glyph advances plus eight letter-spacing advances. Recompute it when the
font or the wordmark changes, with fontTools, from the repository root:

```python
from fontTools.ttLib import TTFont

font = TTFont("packages/ui/fonts/michroma-latin-400.woff2")
cmap = font.getBestCmap()
advance = sum(font["hmtx"][cmap[ord(char)]][0] for char in "TYPERION")
print(advance, font["head"].unitsPerEm, advance / font["head"].unitsPerEm)
# 15004 2048 7.326171875
```

The `pageWordmark` size adds the current `pageBrand` tracking at the element's own font size.
`Wordmark.test.tsx` checks the fallback and final widths at every variant, both responsive title sizes
and doubled text size. The layout-stability spec holds the font request until after first paint, then
runs a late swap and checks both the unchanged link box and the reserved width against loaded text.
