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

For Ioskeley Mono NL, run the same command on `Normal/Unhinted/IoskeleyMonoNL-{Regular,SemiBold}.ttf`
from `IoskeleyMono-NL.zip` in the
[v2.2.0 release](https://github.com/ahatem/IoskeleyMono/releases/tag/v2.2.0), with fontTools 4.69.1
and Brotli 1.2.1.

After a new subset, update `FILE_CHARACTERS` in `src/theme/fontFaces.ts`, which lists what each file
really draws. `fontFaces.test.ts` checks every file's `cmap` against it. Michroma lacks Greek and draws
some symbols, such as `%`, as other text. Its `unicode-range` leaves those out, and Typerion Sans draws
them.

## Licenses

Typerion Sans is Nebula Sans with the family names in its `name` table changed. The SIL Open Font
License forbids a modified version from using its Reserved Font Names, Nebula and Source. The copyright
notice is kept. `LICENSE-NebulaSans.txt` and `OFL-Michroma.txt` apply. `LICENSE-NebulaSans.txt` also
covers the chart `.woff` faces.

`OFL-IoskeleyMono.txt` keeps Ioskeley Mono's upstream copyright and the SIL Open Font License 1.1. It
declares no Reserved Font Name.

## Layout rules

Nothing may move when a web font arrives.

- Every face uses `font-display: optional`, and each fallback in `src/theme/fontFaces.ts` matches its
  face's average advances and vertical metrics with `size-adjust` and metric overrides.
- The page preloads Michroma 400, Typerion Sans 400 and 600, and Ioskeley Mono NL 400, through React
  DOM's `preload` API. Recreating a preload can revalidate a face in use and briefly swap in its
  fallback.
- `sizes.wordmark` is Michroma's advance for "TYPERION" plus eight letter-spacing advances. Recompute
  it when the font or the wordmark changes. `Wordmark.test.tsx` checks it.

The font tests and the app's layout-stability spec check these at desktop and phone widths.
