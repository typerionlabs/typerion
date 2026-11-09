# Fonts

Subsets of Michroma and Nebula Sans, without hinting, made with fontTools' `pyftsubset`:

```sh
U="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0370-03FF,U+2000-206F,U+2070-209F,U+20AC,U+2122,U+2190-21FF,U+2200-22FF,U+2318,U+25B8,U+25BE"
pyftsubset <original>.woff2 --unicodes="$U" --layout-features+=tnum --flavor=woff2 --no-hinting --output-file=<subset>.woff2
```

The range covers Latin-1, Greek, punctuation, super- and subscripts, arrows, maths operators and the
few symbols the site uses. A character outside it falls back to the system font on its own.

Typerion Sans is Nebula Sans with its family names renamed in the `name` table, since the SIL Open
Font License forbids a modified version from using its Reserved Font Names, Nebula and Source. Its
copyright notice is kept, and `LICENSE-NebulaSans.txt` and `OFL-Michroma.txt` apply.

The chart `.woff` faces are unchanged copies from `poc/sandbox/public/fonts/` in the frozen PoC
at `8d88769d`. They keep the same glyphs and advance widths as the page subset and share the
family name Typerion Sans across weights. Matplotlib's fontTools reads WOFF without an additional
Brotli package. `LICENSE-NebulaSans.txt` also covers these chart faces.
