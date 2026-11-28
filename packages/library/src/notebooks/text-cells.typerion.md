---
typerion: 1
title: "Text cells"
summary: "Combine Markdown, formulas and sources with values that follow your controls."
preview: "formulas"
---

<!-- cell intro -->
Write Markdown text cells with live values from earlier cells.
These examples assume you know how to export a TypeScript value, as in [TypeScript imports](/examples/typescript-imports).
Move **Radius** to change the circle's radius and area in the text and formula.

```ts {#circle read="code output"}
import {slider} from 'typerion:input';
import {computed} from 'typerion:signal';

export const radius = slider({label: 'Radius', min: 1, max: 10, value: 3, step: 0.5, unit: 'cm'});
export const area = computed(() => Math.round(Math.PI * radius.get() ** 2 * 10) / 10);
```

<!-- cell markdown {read="code output"} -->
## Read the result

### Markdown

Each example shows its Markdown source above the rendered text.
Use **bold**, *italic*, `code`, [links](https://commonmark.org) and lists:

- One item
- Another

<!-- cell values {read="code output"} -->
## Use it in another cell

### Live values

Write `${cell.<name>.<export>}` to show an export from an earlier cell.
Convert only the cell name to camel case: `by-day` becomes `byDay`, while an export such as `day_count` stays unchanged.

The `circle` cell exports `radius` and `area`.
A circle of radius ${cell.circle.radius} cm has an area of ${cell.circle.area} cm².

## Try a change

Move **Radius** and compare the sentence above with the formula below.
Both follow the same exported values.

<!-- cell formulas {read="code output"} -->
### Formulas

Put LaTeX between single dollar signs for an inline formula, such as $A = \pi r^2$.
Use double dollar signs for a formula on its own line.
Live values work inside either form:

$$A = \pi \times ${cell.circle.radius}^2 = ${cell.circle.area} \, \text{cm}^2$$

A dollar sign before a number stays money: it costs $5.

<!-- cell sources {read="code output"} -->
## Sources and notes

Write `[@key]` to cite an entry in the notebook's BibTeX sources.
Separate multiple keys with semicolons, as in this claim:
π's digits run on without end and never repeat [@oeisPi; @niven1947].

A footnote[^aside] is numbered and listed below the cell that defines it.
Write `[^aside]:` followed by the note's text.

[^aside]: A note keeps supporting detail out of the main sentence.

## Limits

A live value must refer to a cell above the text cell.
Raw HTML appears as text rather than rendered elements.

```bibtex {.references}
@misc{oeisPi,
  author = {{OEIS Foundation Inc.}},
  title = {A000796: Decimal expansion of Pi},
  year = {2026},
  publisher = {OEIS Foundation Inc.},
  url = {https://oeis.org/A000796},
  license = {CC BY-SA 4.0}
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
