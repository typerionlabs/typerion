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

## Tasks

- [ ] Unchecked task with **strong text**
- [x] Checked task with a [guide link](https://example.test/task)
  - [X] Nested completed task
  - Plain nested item
- Plain item beside tasks
- [ ] A task long enough to wrap onto several lines on a phone while its checkbox stays on the first line

- [ ] A loose task.

  Another paragraph in the same task.

1. [x] Ordered task
2. Plain ordered item

- \\[ ] Escaped marker stays text
- \`[x]\` Code marker stays code
- [x]without-separator

## Blocks inside a list

- A list item containing blocks:

  \`\`\`nested
  nested fence
  \`\`\`

  > A quote inside the list.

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

## CommonMark variants

Setext first level
==================

Setext second level
-------------------

An alternative __strong__ and _emphasis_, ***both***, intraword foo_bar_baz and \`a  b\`.

Backslash hard break\\
continues here.

Escapes: \\*literal asterisks\\* and \\[brackets\\] and \\\\.
Entities: &amp; &lt; &gt; &quot; &#65; &#x1F680;.

[Full reference][guide], [collapsed][], and [shortcut].
<reader@example.test>

[guide]: https://example.test/reference "Reference title"
[collapsed]: /collapsed
[shortcut]: #cell-intro

~~~plain
Tilde fence with <literal markup>.
~~~

***

## Imported conventions

<details><summary>Disclosure</summary>Hidden text</details>

Raw break<br>stays text.

<img src="https://example.test/remote.png" width="120" alt="Raw image">

Emoji shortcode :smile: stays literal, Unicode 😄 stays Unicode.

### Heading without generated anchor

[Heading anchor](#heading-without-generated-anchor)

LongUnbrokenStringLongUnbrokenStringLongUnbrokenStringLongUnbrokenStringLongUnbrokenStringLongUnbrokenStringLongUnbrokenStringLongUnbrokenStringLongUnbrokenStringLongUnbrokenString

## Typerion additions

Live value: \${count}. Repeated live value: \${count}.

\`\`\`mermaid
flowchart LR
A["Start"] --> B["Finish"]
\`\`\`

\`\`\`dot
digraph { a[label="Start"]; a -> b[label="Finish"] }
\`\`\`

Typography: "quoted" -- dash --- ellipsis... (c).

[^detail]: A note with **emphasis**, a [reference](https://example.test/note), and $x^2$. Live syntax \${literal} stays literal here.
`;

export const ELEMENT_MARKS = {citations: new Map([['paper', 1]]), notes: new Map([['detail', 1]])};

/** Ordered cells cover heading targets without changing the all-elements layout fixture. */
export const HEADING_LINK_CELLS = [
  '# Results\n\n[Same cell](#results)\n\n## Results\n\n## Results-1\n\n## **Bold** and `code` &amp; [links](https://example.test)\n\n## Café 中文 Привет\n\n## !!!\n\n## cell-intro\n\n## note-1\n\n## source-1\n\n## book-first-note-ref-1-1\n\n## notebooks-sidebar\n\n## page-load-notice\n\n## Live ${cell.value.count}',
  '[Earlier cell](#results)\n\n[Later repeat](#results-2)\n\n[Unicode](#café-中文-привет)\n\n[Missing](#missing-heading)\n\nResults\n=======\n\n## Results-1\n\n## heading\n\n## book-note-1'
] as const;
