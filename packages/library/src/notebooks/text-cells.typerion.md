---
typerion: 1
title: "Text cells"
summary: "Everything a text cell can write, with an example of each."
preview: "formulas"
---

<!-- cell intro -->
Write text cells that combine Markdown with values from the cells above them. The examples use a
TypeScript cell's exports, so start with [TypeScript imports](/examples/typescript-imports) if those are new to you.

Each text cell shows its Markdown above the rendered text. Move **Radius** and watch the values in
the sentence and formula change.

```ts {#circle read="code output"}
import {slider} from 'typerion:input';
import {computed} from 'typerion:signal';

export const radius = slider({label: 'Radius', min: 1, max: 10, value: 3, step: 0.5, unit: 'cm'});
export const area = computed(() => Math.round(Math.PI * radius.get() ** 2 * 10) / 10);
```

<!-- cell markdown {read="code output"} -->
## Markdown

Text is Markdown: **bold**, *italic*, `code`, [links](https://commonmark.org), and lists.

- One item
- Another

<!-- cell values {read="code output"} -->
## Values

Write a live value as `${cell.<name>.<export>}` to read an export from a cell above. Here `circle`
exports `radius` and `area`: a circle of radius ${cell.circle.radius} cm has an area of ${cell.circle.area} cm².

<!-- cell formulas {read="code output"} -->
## Formulas

LaTeX between dollars is a formula, $A = \pi r^2$ inside a sentence, or one on its own line, which
holds values as a sentence does:

$$A = \pi \times ${cell.circle.radius}^2 = ${cell.circle.area} \, \text{cm}^2$$

A dollar before a number stays money: it costs $5.

<!-- cell sources {read="code output"} -->
## Sources and notes

Write `[@key]` to cite an entry in the notebook's BibTeX sources, or separate several keys with
semicolons: π's digits run on without end and never repeat [@oeisPi; @niven1947].

A note[^aside] is numbered and listed under the cell that defines it. Write its definition as
`[^aside]:` followed by the note's text.

[^aside]: An aside that would break the sentence.

```bibtex {.references}
@misc{oeisPi,
  author = {{OEIS Foundation Inc.}},
  title = {A000796: Decimal expansion of Pi},
  year = {2026},
  publisher = {OEIS Foundation Inc.},
  url = {https://oeis.org/A000796},
  licence = {CC BY-SA 4.0}
}

@article{niven1947,
  author = {Niven, Ivan},
  title = {A simple proof that π is irrational},
  journal = {Bulletin of the American Mathematical Society},
  volume = {53},
  number = {6},
  pages = {509},
  year = {1947},
  doi = {10.1090/S0002-9904-1947-08821-2}
}

```
