# Fonts

Subsets of Michroma and Nebula Sans, without hinting, made with fontTools' `pyftsubset`:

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

## First-paint geometry

The page preloads Michroma 400 and Typerion Sans 400 and 600. The semibold face belongs to the first
screen's controls, including a restored draft's title. Preloading it keeps the title and its chevron
from changing width as WebKit prepares the face. All use `font-display: optional`, so a late face keeps
the already painted fallback. The Capsize-derived fallbacks in `src/theme/fontFaces.ts` match average
advances and vertical metrics, not the width of every word. Changing one scale cannot match arbitrary
headings.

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
