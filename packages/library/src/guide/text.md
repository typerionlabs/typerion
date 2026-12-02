# Text and diagrams

A text cell is Markdown: headings, emphasis, links, lists and code. It has no imports. Raw HTML shows as
text, except key notation.

Write `<kbd>Mod</kbd>+<kbd>Enter</kbd>` for ⌘/Ctrl+Enter, or `<kbd>Enter</kbd>` for a plain key.

Write about what the reader sees on the page. The reader never sees the conversation that made the
notebook, or a screenshot of it.

Link to a heading with `[see results](#results)` for `## Results`, with repeats numbered `#results-1`, `#results-2` across all text cells.

The command-line check warns about a fragment link with no heading or anchor in this notebook, so correct the link or add its target.

- **Values:** `${cell.<name>.<export>}` shows a cell's export and follows it, with the cell's name in
  camel case, as `${cell.byDay.total}` for cell `by-day`. See `cells-and-values`. It shows text, a
  number, a boolean or a date, and nothing for `null` or `undefined`. A number shows in the reader's
  locale, to three significant digits without rounding a whole digit away, grouped from five digits:
  `12.3`, `1992`, `1,234,568`, `0.000123`, and `6.63 × 10⁻³⁴` from a billion up or below a millionth. For
  another precision, format it in the placeholder, as `${cell.stats.phi.toFixed(2)}`. Text shows as
  written.
- **Formulas:** LaTeX between dollars, `$A = \pi r^2$` in a sentence, or `$$…$$` on its own line,
  drawn by KaTeX. The editor and the check mark a formula KaTeX can't draw as an error at its command.
- **Sources:** `[@key]` cites a source from the notebook's own BibTeX block, among its closing blocks.
  The editor marks a key with no entry as an error, and an entry nothing cites as a warning. The check
  doesn't report either yet.
- **Notes:** `[^name]` is a numbered note, defined once as `[^name]: …`. The editor marks a note with no
  definition as an error, and a definition nothing references as a warning. The check doesn't report
  either yet.
- **Diagrams:** a ` ```mermaid ` or ` ```dot ` fence in a text cell draws one.

````markdown
---
typerion: 1
title: 'Circles'
---

```ts {#circle}
import {slider} from 'typerion:input';

export const radius = slider({label: 'Radius', min: 1, max: 10, value: 2, step: 1, unit: 'm'});
export const area = Math.PI * radius.get() ** 2;
```

<!-- cell formula -->

A circle's area is $A = \pi r^2$ [@euclid], so a radius of ${cell.circle.radius} m gives
${cell.circle.area} m².

```mermaid
flowchart LR
  radius --> area
```

```bibtex {.references}
@book{euclid, title = {Elements}, author = {Euclid}, year = {-300}}
```
````

Mermaid draws sequences, flowcharts and most other kinds. Graphviz lays out big, tangled graphs well.
