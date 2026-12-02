# Fonts

Subsets of Michroma, Nebula Sans and Ioskeley Mono NL, without hinting, made with fontTools' `pyftsubset`:

```sh
U="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0370-03FF,U+2000-206F,U+2070-209F,U+20AC,U+2122,U+2190-21FF,U+2200-22FF,U+2318,U+25B8,U+25BE"
pyftsubset <original>.woff2 --unicodes="$U" --layout-features+=tnum --flavor=woff2 --no-hinting --output-file=<subset>.woff2
```

The range covers Latin-1, Greek, punctuation, super- and subscripts, arrows, maths operators and the
few symbols the site uses. A character outside it falls back to the system font on its own.

Each family's subset draws fewer characters than that range, and `FILE_CHARACTERS` in
`src/theme/fontFaces.ts` lists what each file really draws. `fontFaces.test.ts` reads every file's
`cmap` against it, so update both together after a new subset. Michroma lacks many symbols, Greek
among them, and draws `%`, `°`, `¢`, `€`, `¼`, `½` and `¾` as other text, such as `%` as "o/o". Its face's
`unicode-range` leaves those out, and the display stack's `Michroma Supplement` family draws them
from Typerion Sans files the page already loads, or from Typerion Sans's own system fallbacks.

Typerion Sans is Nebula Sans with its family names renamed in the `name` table, since the SIL Open
Font License forbids a modified version from using its Reserved Font Names, Nebula and Source. Its
copyright notice is kept, and `LICENSE-NebulaSans.txt` and `OFL-Michroma.txt` apply.

The chart `.woff` faces are unchanged copies from `poc/sandbox/public/fonts/` in the frozen PoC
at `8d88769d`. They keep the same glyphs and advance widths as the page subset and share the
family name Typerion Sans across weights. Matplotlib's fontTools reads WOFF without an additional
Brotli package. `LICENSE-NebulaSans.txt` also covers these chart faces.

## Code font

`ioskeley-mono-nl-latin-{400,600}.woff2` are Normal-width Regular and SemiBold from
[Ioskeley Mono v2.2.0](https://github.com/ahatem/IoskeleyMono/releases/tag/v2.2.0).
The NL family omits programming ligatures. `OFL-IoskeleyMono.txt` preserves the upstream copyright
and SIL Open Font License 1.1. No Reserved Font Name is declared.

The release's web archive contains Standard, not NL. These files come from
`IoskeleyMono-NL.zip`, under `Normal/Unhinted/`, using fontTools 4.69.1 and Brotli 1.2.1.
Apply the range and flags above to each original TTF instead of WOFF2:

```sh
pyftsubset Normal/Unhinted/IoskeleyMonoNL-Regular.ttf --unicodes="$U" --layout-features+=tnum --flavor=woff2 --no-hinting --output-file=ioskeley-mono-nl-latin-400.woff2
pyftsubset Normal/Unhinted/IoskeleyMonoNL-SemiBold.ttf --unicodes="$U" --layout-features+=tnum --flavor=woff2 --no-hinting --output-file=ioskeley-mono-nl-latin-600.woff2
```

| Weight | Original TTF bytes | Full WOFF2 bytes | Subset WOFF2 bytes |
| ------ | ------------------ | ---------------- | ------------------ |
| 400    | 1,309,636          | 305,028          | 28,276             |
| 600    | 1,304,888          | 303,284          | 28,152             |

The same recipe keeps ordinary shaping and glyph closure. Digits are natively tabular at both
weights, so this family needs no separate `tnum` substitution. Missing characters still use the
system stack. Charts keep their existing fonts.

Ioskeley advances are 600/1000 em at both weights. The fallback scales Menlo's 1233/2048 em and
Courier New's 1229/2048 em to that advance, using `size-adjust`. Liberation Mono shares Courier
New's advance. Android's Droid Sans Mono also measures 1229/2048 em and supplies both fallback
weights from its regular face. These local faces cost no network request.

Both web faces explicitly use the same vertical metrics as their fallbacks, avoiding platform-specific
rounding differences. The body font's fallback calculation divides vertical overrides by the scale.
The target is Ioskeley's OS/2 ascent 965, descent −285 and zero line gap. The font tests compare
normal line boxes and wrapped code.
The app's layout-stability test compares code blocks and real editors at desktop and phone widths,
including doubled text size.
Native text rounding permits up to 0.5 CSS px of line-width drift. Wrapping, line heights and
the following cell's position stay unchanged.

## First-paint geometry

The page preloads Michroma 400, Typerion Sans 400 and 600, and Ioskeley Mono NL 400.
Code appears in the opening view of articles and drafts. Its regular preload starts the small subset
before CSS discovers that text. The 600 code face loads only when used. Each font request is
non-blocking and uses `font-display: optional`, so a late face keeps the already painted fallback.

The semibold body face belongs to the first screen's controls, including a restored draft's title.
Preloading it keeps the title and its chevron from changing width as WebKit prepares the face.
The Capsize-derived proportional fallbacks in `src/theme/fontFaces.ts` match average advances and
vertical metrics, not every word's width. Changing one scale cannot match arbitrary headings.

App roots register these files with React DOM's `preload` API, not router head links. React retains
the resource links through hydration. Recreating a font preload can revalidate a face already in use
and temporarily select its fallback, changing a text control's width even though the face was preloaded.

`Wordmark` owns the mark and uppercase text together. Its `compact`, `title` and `notice` variants use
the existing type scale. Callers wrap it in a link when the brand leads somewhere.
Every size reserves its final text width even if a stylesheet refresh reselects the face.
`sizes.wordmark` uses Michroma's glyph advances plus eight letter-spacing advances. Recompute it when
the font or wordmark changes, using fontTools from the repository root:

```python
from fontTools.ttLib import TTFont

font = TTFont("packages/ui/fonts/michroma-latin-400.woff2")
cmap = font.getBestCmap()
advance = sum(font["hmtx"][cmap[ord(char)]][0] for char in "TYPERION")
print(advance, font["head"].unitsPerEm, advance / font["head"].unitsPerEm)
# 15004 2048 7.326171875
```

The `pageWordmark` size adds the current `pageBrand` tracking at the element's own font size.
`Wordmark.test.tsx` checks the fallback and final widths at every variant, both responsive title sizes,
and doubled text size. The layout-stability spec holds the font request until after first paint, then
exercises a late swap and checks both the unchanged link box and the reserved width against loaded text.
