/*
 * Constants.
 */

export const EVERY_ELEMENT = `# Markdown elements

## Section heading

### Subsection heading

#### Fourth-level heading

##### Fifth-level heading

###### Sixth-level heading

A paragraph with **strong emphasis**, *italic emphasis*, ~~strikethrough~~, and \`inline code\`.
A soft line break stays in the paragraph.  
A hard line break starts this line.

[Read the guide](https://example.test/guide), <https://example.test/automatic>, and https://example.test/linked.
A [cell link](#cell-intro), a source [@paper, p. 2], and a note [^detail].

## Lists

- First unordered item
- Second unordered item
  - Nested unordered item
    - Third-level unordered item
  1. Nested ordered item
  2. Another ordered item

3. Third ordered item
4. Fourth ordered item

## Quotation

> A blockquote keeps its own edge.
>
> A second paragraph belongs to the same quotation.
>
> > A nested quotation.

---

## Table

| Observation | Measurement | Interpretation | Reference |
| :--- | ---: | :---: | --- |
| Morning | 42 | A long explanation of the first observation | [Read more](https://example.test/observation) |
| Evening | 24 | A long explanation of the second observation | A second reference |

## Code

\`\`\`typescript
const message = '<not HTML>';
console.log(message);
\`\`\`

\`\`\`plain
Literal code preserves whitespace and <markup>.
\`\`\`

    Indented code remains literal too.

## Image

![A small square](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAABQCAAAAAC7NiHoAAAAYElEQVR4nO3OsQ0AMAzDsJzYs3tWH/DewKBmDZwTuqFf3wACAgICAgICAgICVgM3YdIHCAgICAgICAgICNgN3IRJHyAgICAgICAgICBgN3ATJn2AgICAgICAgICAgNXAB0KqWZZcDm9rAAAAAElFTkSuQmCC "A raster image")

## Formulas

Inline math $x^2 + y^2$ and a display formula:

$$E = mc^2$$

Raw HTML is text: <strong>not an HTML element</strong>.

[^detail]: A note with **emphasis**, a [reference](https://example.test/note), and $x^2$.
`;

export const ELEMENT_MARKS = {citations: new Map([['paper', 1]]), notes: new Map([['detail', 1]])};
