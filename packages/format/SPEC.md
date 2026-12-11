# The notebook file format, version 1

A notebook file is a Markdown file named `<name>.typerion.md` that holds one notebook: its front
matter, its cells in order, and its closing blocks. This document specifies version 1, marked
`typerion: 1` in the front matter.

The words **must**, **must not** and **may** state requirements. A **reader** turns a file into a
notebook. A **writer** turns a notebook into a file. A **parser** is a reader that also produces the
JSON model in [The parsed model](#the-parsed-model), so it can run the conformance fixtures.

## A whole small file

````markdown
---
typerion: 1
title: 'Planets'
summary: 'How far each planet is from the Sun.'
---

<!-- cell intro -->

The planets, by their distance from the Sun.

```csv {#planets key=name}
name,distance
Mercury,0.39
Earth,1
Jupiter,5.2
```

```ts {#farthest read="code output"}
import {rows} from 'cell:planets';

export const farthest = rows.reduce((far, planet) => (planet.distance > far.distance ? planet : far));
```
````

## The file

- The file is UTF-8 text.
- It must not hold a NUL byte (`U+0000`). A reader refuses it with `nul-byte` on line 1.
- A reader drops a byte-order mark (`U+FEFF`) at the start of the file.
- A reader turns each CRLF (`\r\n`), and each lone CR (`\r`), into LF (`\n`) before anything else. Line
  numbers count the same either way.
- A writer writes LF only, and ends the file with one newline.
- Lines count from 1, from the top of the file, front matter included.

A file has three parts, in this order: front matter, the body, and the closing blocks at the end of
the body.

## Front matter

The file opens with a line of exactly `---`, then a YAML mapping, then a line of exactly `---`.

```yaml
---
typerion: 1
title: 'Stars by colour'
summary: 'How hot a star is, from its colour.'
preview: 'hottest'
---
```

- The first line must be `---`, and a later line must be `---` followed by a newline. Otherwise the
  reader refuses the file with `missing-front-matter` on line 1. An empty mapping between the two
  lines (`---` then `---`) counts as no front matter.
- The YAML must be valid. A syntax error, or a key that appears twice, is `front-matter-not-yaml`,
  reported on the line YAML names.
- The YAML must be a mapping of `key: value` lines. A list or a scalar is `front-matter-not-mapping`.

| Key        | Required | Value                                                          |
| ---------- | -------- | -------------------------------------------------------------- |
| `typerion` | Yes      | The number `1`.                                                |
| `title`    | No       | Text. Missing or `title:` alone means no title, `""`.          |
| `summary`  | No       | Text. Missing or `summary:` alone means `""`.                  |
| `preview`  | No       | Text: the name of the cell whose figure previews the notebook. |

- A reader checks `typerion` before the other keys, since a newer format may change them.
- `typerion` missing, or anything other than `1`, is `missing-version`.
- `typerion` as a number above `1` is `newer-version`: the file comes from a newer Typerion.
- A `title` or `summary` that isn't text, such as `[1, 2]`, is `invalid-front-matter-field`. So is a
  `preview` that isn't text, such as `3` or a bare `preview:`.
- A `preview` must name a cell the notebook has. Otherwise it is `unknown-preview-cell`.
- A title that holds only invisible characters reads as `""`. Invisible means whitespace, Unicode
  separators (`\p{Z}`), format characters (`\p{Cf}`) and control characters (`\p{Cc}`). For example,
  `title: "​​"` reads as no title.
- Every other key is **kept**: a reader keeps its value, and a writer writes it back after the known
  keys.
- A key of `__proto__`, `constructor` or `prototype` is `reserved-front-matter-key`, so no tool that
  reads the kept keys can reach an object's prototype through one. A lock refuses a package of those
  names the same way, with `invalid-lock-entry`.

```yaml
theme: midnight # kept as {"theme": "midnight"}
```

A front matter error reports the line of the key it is about. One with no key to point at, such as a
missing `typerion` or a front matter that isn't a mapping, reports line 2, where the YAML starts.

## The body

The body is everything after the closing `---`. A reader splits it into top-level blocks with
CommonMark's block rules. Only top-level blocks matter. A fence inside a list item or a block quote
is part of the prose around it, whatever its info string says.

Each top-level block is one of these:

| Block           | How it starts                             | What it is                   |
| --------------- | ----------------------------------------- | ---------------------------- |
| Text marker     | `<!-- cell intro -->`                     | Starts a text cell.          |
| Cell fence      | A fence with `{#name}`                    | A code or data cell.         |
| Companion fence | A fence with `{for=name}`                 | Part of a cell's view shell. |
| Closing block   | A fence with `{.references}` or `{.lock}` | The sources or the lock.     |
| Prose           | Anything else                             | Part of a text cell.         |

A reader checks the blocks from the top. It stops at the first error.

## Fences and attributes

A cell, companion or closing block is a fenced code block. Its info string is a language, then
attributes in braces.

````text
```ts {#series read="code output" width=wide}
````

- The info string is `<language>`, optional spaces, then optional `{<attributes>}`, and nothing
  else. A language holds no spaces and no `{`. `ts{#a}` is the same as `ts {#a}`.
- The braces run from the first `{` to the last `}`. So `ts {#a} {.b}` is one pair of braces holding
  `#a} {.b`, which reads as `#a` and `.b`.
- An info string with anything more, such as `ts foo {#a}`, is no cell. The fence is prose.
- Attributes follow Pandoc's syntax. Each one is separated from the next by spaces:

| Form          | Example              | Meaning                                                  |
| ------------- | -------------------- | -------------------------------------------------------- |
| `#name`       | `#series`            | The cell's name.                                         |
| `.class`      | `.lock`              | A class. Only `.references` and `.lock` mean anything.   |
| `key=value`   | `read=output`        | A value with no spaces, `"` or `}`.                      |
| `key="value"` | `read="code output"` | A quoted value. `\` escapes the next character, as `\"`. |

- A name, class or key holds letters, digits, `_` and `-`.
- A reader ignores text in the braces that matches none of these forms.
- When an attribute appears twice, the first one counts.

### Fence length

A reader follows CommonMark: a fence is three or more backticks or tildes, and it closes at a line of
the same character that is at least as long.

A cell, companion or closing fence must close. One that runs to the end of the file is
`unclosed-fence`, reported on its opening line. A prose fence may run to the end: it stays prose.

A reader counts a fence that runs to the end as closed when its last line, without its spaces, is a run
of backticks and tildes that starts with the opening's character and is at least as long. That holds
even where CommonMark reads the line as content, as with four spaces of indent or a mix of the two
characters, such as ` ``~ `. The line then stays in the source.

A writer always uses backticks. It makes each fence one longer than the longest run of backticks in
the source, and at least three long:

`````markdown
````ts {#holds-fence}
const md = `
```ts
x
```
`;
````
`````

### Source

A fence's source is its content without the final line break. The writer adds that one line break
back, so a source keeps its exact text, whether or not it ends with a newline.

| Fence content                                 | Source      |
| --------------------------------------------- | ----------- |
| `x = 1` then the closing fence                | `"x = 1"`   |
| `x = 1`, a blank line, then the closing fence | `"x = 1\n"` |
| A blank line, then the closing fence          | `""`        |

## Cell names

A cell's name is a lowercase letter, then lowercase letters, digits and dashes:
`^[a-z][a-z0-9-]*$`. Other cells import a cell by its name, as `cell:<name>`.

- A name that breaks the rule is `invalid-cell-name`, as `{#My_Cell}`.
- Names are unique across every kind of cell. A second cell with a name is `duplicate-cell-name`,
  reported at the second one.

## Code cells

A code cell is a fence whose attributes hold `#name`. Its language tag says what it is.

| Tag                | Cell language in the model | The writer writes |
| ------------------ | -------------------------- | ----------------- |
| `ts`, `typescript` | `ts`                       | `ts`              |
| `python`, `py`     | `py`                       | `python`          |
| `r`                | `r`                        | `r`               |
| `lua`              | `lua`                      | `lua`             |
| `sql`              | `sql`                      | `sql`             |
| `csv`              | `data`                     | `csv`             |

- Tags are case-sensitive. Any other tag on a named fence, such as `ruby` or `Python`, is
  `unknown-cell-language`.
- A writer writes each cell as `<tag> {#<name> <attributes>}`, with `{#<name>}` alone when it has no
  attributes.

````markdown
```python {#calc}
x = 1
```
````

### The `read` attribute

`read` says what read mode shows of a cell. Every cell takes it, text cells included. Its value is
`code`, `output`, or both, separated by single spaces.

| Attribute            | `read` in the model  | Read mode shows          |
| -------------------- | -------------------- | ------------------------ |
| None                 | `null`               | The default: the output. |
| `read=output`        | `["output"]`         | The output.              |
| `read="code output"` | `["code", "output"]` | The code and the output. |
| `read=""`            | `[]`                 | Nothing.                 |

Any other part, such as `read=everything`, is `invalid-read-part`.

### Kept attributes

A reader keeps every attribute it doesn't read, with its value, in order. A writer writes them back
after the known ones.

````markdown
```ts {#a read=output width=wide}
export const a = 1;
```
````

This cell keeps `[["width", "wide"]]`. Each language reads these attributes and keeps the rest:

| Language                | Attributes it reads           |
| ----------------------- | ----------------------------- |
| `ts`, `py`, `lua`, `md` | `read`                        |
| `data`                  | `read`, `key`, `set`, `types` |
| `sql`                   | `read`, `columns`             |
| `r`                     | `read`, `shares`              |

So `columns=` on a TypeScript cell is kept, not read. A cell keeps its classes too, in order, such as
`.wide` in `{#a .wide}`.

## Metadata names

Names in data `key`, `set` and `types`, SQL `columns`, and R `shares` use one encoding. A writer
percent-encodes each name once, as JavaScript's `encodeURIComponent` does. A reader decodes it once.
The decoded model holds the actual name, with no trimming or Unicode normalization.

The empty name has the token `%`, which no nonempty name encodes to:

| Actual name  | Name token     |
| ------------ | -------------- |
| `""`         | `%`            |
| `first name` | `first%20name` |
| `a:b`        | `a%3Ab`        |
| `%`          | `%25`          |
| `%20`        | `%2520`        |
| `"quoted"`   | `%22quoted%22` |

An empty token is not a name. An empty whole list, such as `set=""`, has no entries. Thus `set=%`
holds one empty column, while `set=""` holds none. A space separates entries, so a name's space is
`%20`, never an extra separator.

A malformed escape such as `%zz`, an incomplete escape such as `%2`, or an invalid UTF-8 escape is
an error. The lone `%` token is the empty-name spelling, not a malformed escape. This rule applies
only to names, not R shared types or the `read` display enum.

Names can hold any valid Unicode text. A lone UTF-16 surrogate is not Unicode text and a writer
refuses it with `unwritable-attribute`. Encoded NUL and CR are valid name characters without placing
those bytes in the file. CSV header names use this same codec at the notebook file boundary. The
parsed model's CSV source always holds plain, decoded names.

## Data cells

A data cell is CSV in a `csv` fence, with a header row first.

````markdown
```csv {#measured key=name set="side colour" types="born:date"}
name,side,colour,born
Rigel,right,blue,1990-01-01
Betelgeuse,left,red,
```
````

- `key=<name>` names the column other cells look a row up by. `key=%` names an empty header. With no
  `key` attribute, no key column is set.
- `set="<name> <name>"` lists the columns that hold a fixed set of values. Names use the common
  metadata encoding and entries have single spaces between them. `set=""` means none.
- `types="<name>:<type> …"` sets a column's type. The type is `number`, `text`, `boolean` or
  `date`. The name uses the common metadata encoding. An entry with a bad name, a missing colon,
  extra type suffixes or an unknown type is `invalid-column-type`. `types=""` means none.
- A repeated type name keeps its first place and its last type.
- A malformed name in `key` or `set` is `invalid-column-name`, reported on the fence's line.
  A raw empty key or an empty entry in a nonempty `set` list is malformed. Use `%` for an empty name.
- A writer writes `key`, `set` and `types` in that order, before `read`, and only those the author
  set.

The CSV must read as a table:

- A field in double quotes may hold commas, line breaks, and `""` for one quote.
- A quoted field with no closing quote is `csv-unclosed-quote`, reported on the field's line.
- Every row must have as many fields as the header. A row that doesn't is `csv-row-length`, reported
  on the row's line.
- One final line break ends the last row. A blank line after it is a row of one empty field.
- An empty source is an empty table.

For syntax-only consumers, `@typerionlabs/format/data` exports
`findCsvSyntaxProblem(text, delimiter)`. It scans without materializing values or rows and returns
the same original-source error span and message as `parseCsv`. It does not enforce row width,
so syntax-valid ragged CSV and TSV remain accepted. Data cells still apply the table rules above.

### Header names in the file

Only the header names use the common percent encoding in a notebook file. Data values are ordinary
CSV and a value such as `%00` stays literal text. Raw CSV and TSV imports and exports are ordinary
CSV too, with no notebook name decoding.

The encoding retains CSV quote wrappers and restores doubled quotes in decoded source:

| Plain model CSV header | Notebook file header |
| ---------------------- | -------------------- |
| `first name`           | `first%20name`       |
| `"first name"`         | `"first%20name"`     |
| `""`                   | `"%"`                |
| `,next`                | `%,next`             |
| `%20`                  | `%2520`              |
| `"a""b"`               | `"a%22b"`            |
| `""tail`               | `""tail`             |

A quoted name's CR, NUL or LF uses `%0D`, `%00` or `%0A` inside its quote wrappers. A BOM in a name
uses `%EF%BB%BF`. A writer preserves the exact plain CSV source, including its quote placement and
quoted-prefix/unquoted-suffix forms, when the file is read back. A manually written wire name whose
decoded value needs quotes gets valid plain CSV quoting. The parsed source is never an encoded CSV
dialect.

Decode the whole name once. A raw empty name token, including `""`, is malformed. Use `%` or `"%"`
for an empty name. A malformed escape or invalid encoded UTF-8 is `invalid-column-name`, reported
on that header field's starting file line. Empty source still means no records, not one empty header.

Physical CR and NUL outside encoded header names keep the whole-file rules. In particular, this
encoding makes no new promise that arbitrary control characters in row values survive a notebook
file. An ordinary CSV or TSV import preserves quoted CR payloads and recognizes structural CRLF.
A file export quotes a first field beginning with a literal BOM, keeping it distinct from the one
optional transport BOM.

Whether each value fits its column's type is not part of the format. The compiler checks that.

## SQL cells

A SQL cell is a `sql` fence. Its `columns` attribute holds the result's columns from its last run.
Typerion writes it, never the author.

````markdown
```sql {#launches columns="target:text missions:number first%20launch:date? note:other"}
select target, count(*) as missions, min(launched) as "first launch", null as note
from cell.missions
group by target
```
````

- Each entry is `<name>:<type>`, separated by single spaces. A `?` after the type means the column
  held a null.
- The type is `number`, `text`, `boolean`, `date` or `other`.
- The name uses the common metadata encoding, including `%` for an empty column name. A reader
  splits the entry at its last colon and decodes the name.
- An entry that breaks these rules, such as `year:integer`, is `invalid-result-column`. So is a bad
  percent-escape, such as `%zz`.
- `columns=""` is a result with no columns, `[]`. No `columns` attribute means the cell hasn't run,
  `null`.

## R cells

An R cell is an `r` fence. Its `shares` attribute holds the names the cell shares, from its last run,
each with its value's TypeScript type. Typerion writes it, never the author.

````text
```r {#fit shares="count:number sizes:(\"small%20one\"|\"big\")[] model:R"}
#' @export
count <- 3
```
````

- Each entry is `<name>:<type>`, separated by single spaces. A reader splits it at its first colon.
- The type `R` marks a value only R cells can read.
- A shared name uses the common metadata encoding and must be nonempty: it names an R binding,
  not a data or SQL column.
- A writer writes the type without spaces, except inside string literals, where it percent-encodes
  each space and `%`.
- A reader percent-decodes the type once, without interpreting the empty-name token. A writer
  refuses a type that would read back otherwise: one with a space outside its strings, such as
  `number | null`, or a `%` escape outside them.
- An entry with no colon, an empty decoded name or an empty type is `invalid-shared-name`. So is a
  bad percent-escape, such as `%zz`.
- `shares=""` shares nothing, `[]`. No `shares` attribute means the cell hasn't run, `null`.

## Text cells

A text cell is Markdown prose. It starts at a marker, a top-level HTML comment on its own line:

```markdown
<!-- cell intro -->
<!-- cell intro {read="code output"} -->
```

- The marker is exactly `<!-- cell <name> -->`, or `<!-- cell <name> {<attributes>} -->`, with
  single spaces. Anything else, such as `<!--cell intro-->`, is an ordinary comment in the prose.
- The name is every character up to the next space. So `<!-- cell a{read=code} -->` is a marker
  named `a{read=code}`, which is `invalid-cell-name`.
- The marker takes `read`, and keeps unknown attributes and classes. A `#name` in its braces is
  ignored, since the marker names the cell.
- The cell's source runs from the line after the marker to the line before the next marker, cell
  fence, companion fence or closing block, or to the end of the file. A reader keeps those lines
  exactly, then removes trailing whitespace from the end.
- A blank line right after the marker belongs to the source. A source may be empty.
- A writer writes the marker, a line break, then the source with trailing whitespace removed, just
  as the reader does. Pasted prose ending with a line break can be saved.

```markdown
<!-- cell spaced -->

Hello.
```

This cell's source is `"\nHello."`.

Write `<kbd>Mod</kbd>+<kbd>Enter</kbd>` for ⌘/Ctrl+Enter, or `<kbd>Enter</kbd>` for a plain key. Only literal key text without attributes or nested markup is supported.

### Prose without a marker

Prose with no marker before it becomes a text cell of its own, so hand-written Markdown reads too.
It is named `text`, then `text-2`, `text-3`, and so on, skipping every name a marker or cell fence
gives anywhere in the file. So a `{#text}` cell after the prose takes `text`, and the prose takes
`text-2`. Its source starts at its first block.

````markdown
# A notebook written by hand

```ts {#a}
export const a = 1;
```

More prose.
````

This reads as three cells: `text`, `a` and `text-2`. A writer then writes `<!-- cell text -->` and
`<!-- cell text-2 -->` before them.

### Fences in prose

A fence with no `#name`, `for=`, `.references` or `.lock` is part of the prose, so a text cell can
show code:

````markdown
<!-- cell intro -->

Run this in a terminal:

```bash
bun run check
```
````

When such a fence's tag is a cell language (`ts`, `typescript`, `python`, `py`, `r`, `sql` or
`csv`), it is most likely a cell its author forgot to name. A reader still reads it as prose, and
reports the warning `unnamed-cell-fence` on its opening line:

````text
This python block has no name, so it reads as text and nothing checks or runs it. Name it to make it
a cell, as in ```python {#name}.
````

The warning covers top-level fences only.

## View shells

A cell that draws a view may have its HTML and CSS in companion fences after it. A companion fence
has `for=<name>` and no `#name`.

````markdown
```ts {#spiral}
export const spiral = 1;
```

```html {for=spiral}
<canvas></canvas>
```

```css {for=spiral}
canvas {
  inline-size: 100%;
}
```
````

- A companion must come after the cell it names. One with no cell of that name above it is
  `companion-without-cell`.
- When two companions set the same part, the last one counts.
- A `css` fence sets the shell's CSS. A fence with any other tag, such as `svg` or `js`, sets its HTML,
  and a writer writes it back with the tag `html`.
- A shell with HTML and no CSS has CSS `""`. A writer writes the HTML fence right after its cell, text
  cells included, then the CSS fence when the CSS is not empty.
- A companion's other attributes are not kept.

## Closing blocks

Two optional blocks close the file. A writer writes them after the last cell, in this order.

A reader takes a closing block anywhere in the body, with cells after it. When a file holds two sources
blocks, or two lock blocks, the last one counts, and the reader warns with `repeated-closing-block` on
the later one.

A fence whose info string is exactly `toml` and a bare `.lock` is a plain code block, not the lock, since
the class belongs in braces. The reader warns with `unread-lock-fence` on its opening line, whether or not
the file has a lock elsewhere.

### Sources

A fence with the class `.references` holds the notebook's sources as BibTeX. Text cells cite one as
`[@key]`. A reader keeps the source as text, without parsing it. A writer uses the tag `bibtex`.

````markdown
```bibtex {.references}
@misc{rigel, title = {Rigel}, year = {2026}}
```
````

### Lock

A fence with the class `.lock` holds the package and notebook import lock as TOML. Typerion updates
checked package pins and dependencies. `[pypi]` names each Python distribution explicitly. A runner
installs only what the lock names and never guesses a distribution from an import. A tool may write a
pin when an author first imports a package. A writer uses the tag `toml`.

```toml
[imports]
"typerion:milo/analysis" = "<64 lowercase hex digits>"

[data]
"data/stars.csv" = "<64 lowercase hex digits>"

[npm]
axios = "1.20.0"

[pypi]
plotly = { version = "7.1.0", sha256 = "<64 hex digits>" }

[cran]
"data.table" = "1.18.6.1"

[resolved.pypi]
plotly = { version = "7.1.0", sha256 = "<64 hex digits>", root = true, closure_sha256 = "<64 hex digits>" }

[resolved.cran]
rlang = "1.1.6"
```

- `[imports]` pins published notebooks by their exact authored canonical specifiers. A key must be
  `typerion:workspace/name` or `typerion:@workspace/name`, where each workspace and name starts
  with a lowercase ASCII letter and continues with lowercase ASCII letters, digits or hyphens.
  Each value must be the snapshot SHA-256 as 64 lowercase hex digits. A reader rejects malformed
  keys, values and non-table `imports` with `invalid-lock-entry`; it omits empty imports from the
  model. `imports` is reserved and must not appear among kept lock keys.
- `[data]` pins the notebook's files: each key is a file's path relative to the notebook, and each
  value is that file's SHA-256 as 64 lowercase hex digits. A cell reads a file by this path, so the
  same text names the same bytes in a saved draft, a publication and a downloaded folder. A
  notebook without `[data]` has no files. A reader omits an empty table from the model. `data` is
  reserved and must not appear among kept lock keys.
- A file's path follows one narrow rule, so a downloaded folder, `<name>/<name>.typerion.md` beside
  `<name>/data/…`, unpacks the same on every system. The rule can only loosen later, since
  loosening breaks no notebook but tightening would:
  - It starts with `data/` and names folders and then a file, separated by `/`, with no empty,
    `.` or `..` part.
  - Each part holds only unaccented ASCII letters, digits, `.`, `_` and `-`, and doesn't start or
    end with `.`. Windows drops a trailing dot, so `data/a.` would unpack as `data/a`.
  - No part's stem, before its first `.`, is a Windows device name in any case: `con`, `prn`,
    `aux`, `nul`, `com0` to `com9` or `lpt0` to `lpt9`.
  - It is at most 200 characters.
  - No two paths are equal ignoring ASCII case, and no path, ignoring ASCII case, is a folder
    another path needs, as `data/a` beside `data/a/b.csv`.
  - No two paths spell a folder differently, ignoring ASCII case.
- `[npm]`, `[pypi]`, `[cran]` and `[luarocks]` pin the packages cells import, by name.
- `[resolved.npm]` and `[resolved.cran]` pin what those packages depend on.
- `[resolved.pypi]` records the complete Python environment, including direct pins, with every version
  and SHA-256. Exactly the direct distributions carry `root = true` and the same `closure_sha256`.
  Transitive entries omit both fields. A root without the digest is readable partial data, but cannot
  be reused as a complete lock: the browser must resolve it again with micropip. A matching digest,
  unchanged direct-root set and matching pins permit reuse without an interpreter. A browser check
  resolves changed roots or pins with micropip. Execution never resolves packages.
- `[resolved.luarocks]` records the complete Lua environment. Direct rocks carry `root = true`
  and the same `closure_sha256`. Each root pin and resolved rock stores `lua = { modules = { ... },
  files = { ... } }`: `modules` maps provided require names to installed relative file paths, and
  `files` maps every installed Lua path to its lowercase SHA-256. The runtime checks these against
  the source-rock archive and checks dependency versions before loading code.
- An entry is a version string, or an inline table with `version` and an optional `sha256`. The
  `sha256` is the package file's SHA-256 as 64 lowercase hex digits. Only `[resolved.pypi]` and
  `[resolved.luarocks]` accept `root`, and its only accepted value is `true`. The `closure_sha256`
  is 64 lowercase hex digits and is accepted only alongside `root = true` in those tables.
  The `lua` field is accepted only in LuaRocks entries.
- Every other top-level table, such as `[nodes]`, is kept as written.

The closure digest is SHA-256 over the UTF-8 bytes of `typerion:pypi-closure:1\n` followed by a
compact JSON array. Each element is `[canonicalName, version, lowercaseWheelSha256, isRootBoolean]`
for one resolved Python entry. Canonicalize names under PEP 503: lowercase them and replace each run
of `.`, `_` or `-` with `-`. Sort the tuples by canonical name in Unicode code point order. Do not
include `closure_sha256` in the digest. Encode the resulting digest as lowercase hexadecimal.

The digest detects accidental edits and partial locks; it does not establish authenticity or prove
dependency completeness. Native micropip produces the resolved closure; at execution, the runtime
remains authoritative for dependency, marker and version validation under PEP 508.

The Lua closure digest is SHA-256 over the UTF-8 bytes of a compact JSON array. Each element is
`[name, version, archiveSha256, sortedModuleEntries, sortedFileEntries]` for one resolved rock.
Sort rocks, module entries and file entries by key in Unicode code point order. Each entry list
contains `[key, value]` pairs. Names are lowercase LuaRocks names. The digest excludes root markers
and itself. A complete root set and matching witness permit reuse without resolving metadata again.

| Problem                                       | Code                 | Example                    |
| --------------------------------------------- | -------------------- | -------------------------- |
| The block is not valid TOML                   | `lock-not-toml`      | `[npm`                     |
| An ecosystem is not a table                   | `invalid-lock-entry` | `npm = "axios"`            |
| An entry has no version text                  | `invalid-lock-entry` | `axios = 3`                |
| A `sha256` is not 64 hex digits               | `invalid-lock-entry` | `sha256 = "XYZ"`           |
| A root witness has another value or ecosystem | `invalid-lock-entry` | `root = false`             |
| A closure digest is malformed or misplaced    | `invalid-lock-entry` | `closure_sha256 = "XYZ"`   |
| An import table or pin is malformed           | `invalid-lock-entry` | `imports = "x"`            |
| A data table is not a table                   | `invalid-lock-entry` | `data = "x"`               |
| A data path breaks the path rule              | `invalid-lock-entry` | `"data/../x.csv"`          |
| A data hash is not 64 lowercase hex digits    | `invalid-lock-entry` | `"data/x.csv" = "XYZ"`     |
| Two data paths collide in a downloaded folder | `invalid-lock-entry` | `data/A.csv`, `data/a.csv` |

A TOML syntax error reports the line TOML names. Every other lock error reports the lock fence's
opening line.

A writer writes `imports`, then `data`, then the ecosystems in the order `npm`, `pypi`, `cran`, `luarocks`, then the
`resolved` tables in the same order, then the kept tables. Top-level values that aren't tables,
which TOML must put before any table, come first. It sorts entries by name, by Unicode code point
once lowercased, then by code point, so the order never depends on the runtime's locale and `R6`
sorts among the lowercase names. It sorts `data` paths by plain code point order, which for an
ASCII path is also UTF-16 code-unit order. It writes an entry with a hash or root witness as an inline table
on one line, and every other package entry as a version string. A writer omits empty imports, data and
ecosystems, and leaves out the lock block when the lock is empty.

### Published notebook snapshots

A published notebook snapshot contains the exact raw notebook-file string as `source`, its snapshot
digest as `sha256`, and an attachment `manifest`. Each manifest entry is a strict object with a
`path` string, a `sha256` of 64 lowercase hexadecimal digits, and a nonnegative safe-integer `bytes`
count. The snapshot is also a strict object. Manifest paths must be unique and strictly ascending
in UTF-16 code-unit order, and follow the lock's path rule for `[data]`, case collisions included,
so a manifest can't name a file its notebook couldn't.

The snapshot digest is SHA-256 over the UTF-8 encoding of `JSON.stringify(source)`, one newline,
and a compact JSON manifest array. Each entry's object keys appear in the fixed order `path`,
`sha256`, `bytes`. Encode the digest as lowercase hexadecimal. Neither source nor paths are
normalized. The snapshot digest covers the manifest metadata; it is not a substitute for checking
attachment bytes against their hashes.

## What a writer writes

A writer writes, in order:

1. `---`, `typerion: 1`, `title: <title>`, `summary: <summary>`, then `preview: <name>` when the
   notebook has one. Each value is a JSON string, as `title: "Planets"`.
2. The kept front matter keys, as YAML, then `---`.
3. A blank line.
4. Each cell, then each closing block, with one blank line between blocks.
5. One final newline.

Within a cell's braces, a writer writes the name first, then the classes, then the language's own
attributes, then `read`, then the kept attributes. It writes a value bare when it holds no whitespace,
`"` or `}`, and in double quotes otherwise, with a `\` before each `\` and `"`: `read=output`,
`read="code output"`, `read=""`, `note="say \"hi\""`.

### What a writer refuses

A writer must not write a file its reader refuses or reads as a different notebook. It throws a
`NotebookWriteError` with one of these stable codes and a reason:

| Code                   | When                                                                              |
| ---------------------- | --------------------------------------------------------------------------------- |
| `invalid-notebook`     | The notebook fails the notebook schema, `./schemas`' `notebookSchema`.            |
| `duplicate-cell-name`  | Two cells share a name.                                                           |
| `unknown-preview-cell` | `preview` names no cell.                                                          |
| `reserved-key`         | A kept key is one the format reads, or `__proto__`, `constructor` or `prototype`. |
| `unwritable-attribute` | An attribute can't be written so it reads back the same.                          |
| `unwritable-prose`     | Prose would start a new block, or leave one open before more blocks.              |
| `unwritable-character` | The emitted file would hold raw NUL or CR.                                        |
| `read-back-differs`    | The file would read back as anything else. The writer checks this last.           |

The schema holds what can be checked of one value alone:

- A cell name follows the naming rule. A class or attribute name holds letters, digits, `_` and `-`.
  An ordinary attribute value holds no line break.
- Decoded data `key`, `set` and `types` names and SQL column names are strings, including empty
  strings. The writer encodes them before checking the emitted text. R shared names and types are
  not empty.
- A `sha256` or `closureSha256` is 64 lowercase hex digits, and an ecosystem in the lock has entries.
  `closureSha256` is permitted only on a resolved Python entry with `isRoot: true`.
- Import pins use canonical notebook specifiers and 64 lowercase hexadecimal digits. An empty
  `imports` mapping writes as omitted.
- Data pins follow the path rule and use 64 lowercase hexadecimal digits. An empty `data` mapping
  writes as omitted.
- A title is `""` or holds something visible. A kept front matter value is text, a finite number, a
  boolean, `null`, or a list or plain mapping of them. A kept lock value is the same, without `null`
  and with dates.

The rest are explicit checks:

- A kept attribute the cell's language reads, or a backtick in a fence's attribute value, which a
  backtick fence's info string can't hold, is `unwritable-attribute`. So is a column or shared name
  with a lone surrogate.
- Prose with a top-level line that would read as a marker, cell fence, companion or closing block is
  `unwritable-prose`. So is prose that leaves a fence or HTML block open when more blocks follow it.
  As the file's last block, it may run to the end.

## The round-trip rule

A writer's output must read back to the same notebook. Writing that notebook again must give the same
bytes:

```text
write(notebook) = file
read(file)      = notebook
write(read(file)) = file
```

A hand-written file may change on its first write: tags become `ts` and `python`, unmarked prose
gains markers, quoting and spacing settle, closing blocks move to the end, and lock entries sort. From
then on, it stays the same.

## Errors and warnings

An **error** means the reader can't read the file. It stops, and reports one code, one line and one
reason. A **warning** means the file reads, but something in it is likely a mistake. The reader
reports each warning with a code, a line and a reason, and still returns the notebook.

`@typerionlabs/check` reports a warning as a problem, so the check fails until the author fixes it.

### Error codes

| Code                         | Line                       | When                                                  |
| ---------------------------- | -------------------------- | ----------------------------------------------------- |
| `nul-byte`                   | 1                          | The file holds a NUL byte.                            |
| `missing-front-matter`       | 1                          | The file doesn't open with front matter.              |
| `front-matter-not-yaml`      | The line YAML names        | The front matter isn't valid YAML.                    |
| `front-matter-not-mapping`   | 2                          | The front matter isn't a mapping.                     |
| `missing-version`            | `typerion`, or 2           | `typerion` is missing or isn't `1`.                   |
| `newer-version`              | `typerion`                 | `typerion` is a number above `1`.                     |
| `invalid-front-matter-field` | The key                    | `title`, `summary` or `preview` isn't text.           |
| `reserved-front-matter-key`  | The key                    | A key is `__proto__`, `constructor` or `prototype`.   |
| `unknown-preview-cell`       | `preview`                  | `preview` names no cell.                              |
| `invalid-cell-name`          | The fence or marker        | A name breaks the naming rule.                        |
| `duplicate-cell-name`        | The second fence or marker | Two cells share a name.                               |
| `unknown-cell-language`      | The fence                  | A named fence's tag is no cell language.              |
| `unclosed-fence`             | The fence                  | A cell, companion or closing fence never closes.      |
| `invalid-read-part`          | The fence or marker        | `read` holds something other than `code` or `output`. |
| `csv-unclosed-quote`         | The field's line           | A quoted CSV field never closes.                      |
| `csv-row-length`             | The row's line             | A CSV row's field count differs from the header's.    |
| `invalid-column-name`        | The fence                  | A data `key` or `set` name is malformed.              |
| `invalid-column-type`        | The fence                  | A `types` entry is malformed.                         |
| `invalid-result-column`      | The fence                  | A `columns` entry is malformed.                       |
| `invalid-shared-name`        | The fence                  | A `shares` entry is malformed.                        |
| `companion-without-cell`     | The fence                  | A `for=` names no cell above it.                      |
| `lock-not-toml`              | The line TOML names        | The lock isn't valid TOML.                            |
| `invalid-lock-entry`         | The lock fence             | A lock table or entry is malformed.                   |

Within one fence, a reader checks in this order: that the fence closes, its language, its name, its
CSV, `read`, then the language's own attributes.

### Warning codes

| Code                     | Line             | When                                                                             |
| ------------------------ | ---------------- | -------------------------------------------------------------------------------- |
| `unnamed-cell-fence`     | The fence        | A top-level fence in a cell language has no `#name`.                             |
| `repeated-closing-block` | The second block | A second sources or lock block replaces the first.                               |
| `unread-lock-fence`      | The fence        | A fence whose info string is `toml .lock`, without braces, so it isn't the lock. |

A reader reports warnings only for a file it can read. A warning never stops a read or changes the
notebook. How severe it is belongs to the tool that reports it.

## The parsed model

A parser produces this JSON for a file it can read. Every key is always present unless the table says
otherwise.

```json
{
  "version": 1,
  "title": "Planets",
  "summary": "",
  "preview": null,
  "frontMatter": {},
  "cells": [
    {
      "name": "farthest",
      "language": "ts",
      "source": "export const farthest = 1;",
      "read": ["code", "output"],
      "classes": [],
      "attributes": [["width", "wide"]],
      "shell": null
    }
  ],
  "references": "",
  "lock": {"packages": {}, "resolved": {}, "kept": {}},
  "warnings": []
}
```

### The notebook

| Key           | Type             | Meaning                                                     |
| ------------- | ---------------- | ----------------------------------------------------------- |
| `version`     | number           | Always `1`.                                                 |
| `title`       | string           | The title, `""` for none.                                   |
| `summary`     | string           | The summary, `""` for none.                                 |
| `preview`     | string or `null` | The preview cell's name.                                    |
| `frontMatter` | object           | The kept front matter keys and their values.                |
| `cells`       | array            | The cells, in file order.                                   |
| `references`  | string           | The sources block's source, `""` for none.                  |
| `lock`        | object           | The lock.                                                   |
| `warnings`    | array            | Each warning: `{"code", "line", "message"}`, in file order. |

### A cell

| Key          | Type             | Meaning                                                        |
| ------------ | ---------------- | -------------------------------------------------------------- |
| `name`       | string           | The cell's name.                                               |
| `language`   | string           | `ts`, `py`, `r`, `sql`, `data` or `md`.                        |
| `source`     | string           | The cell's source.                                             |
| `read`       | array or `null`  | The `read` parts, or `null` with no `read` attribute.          |
| `classes`    | array            | The classes in the cell's braces, in order.                    |
| `attributes` | array            | The kept attributes, each `[key, value]`, in order.            |
| `shell`      | object or `null` | The view shell, `{"html", "css"}`, or `null` for none.         |
| `key`        | string or `null` | Data cells only. The key column.                               |
| `set`        | array            | Data cells only. The fixed-set columns.                        |
| `types`      | array            | Data cells only. Each `{"name", "type"}`, in order.            |
| `columns`    | array or `null`  | SQL cells only. Each `{"name", "type", "hasBlank"}`, in order. |
| `shares`     | array or `null`  | R cells only. Each `{"name", "type"}`, in order.               |

### The lock

| Key        | Type   | Meaning                                                     |
| ---------- | ------ | ----------------------------------------------------------- |
| `packages` | object | By ecosystem, then package name: `{"version", "sha256"}`.   |
| `resolved` | object | The same, for the `[resolved.*]` tables.                    |
| `imports`  | object | Optional published notebook specifiers and snapshot hashes. |
| `data`     | object | Optional file paths and their SHA-256s.                     |
| `kept`     | object | The kept tables and their values.                           |

`sha256` is `null` for an entry with no hash. A resolved Python root has `isRoot: true` and may have
`closureSha256`; a root without it is partial data. An ecosystem with no entries is left out.

```json
{
  "packages": {"npm": {"axios": {"version": "1.20.0", "sha256": null}}},
  "resolved": {"cran": {"rlang": {"version": "1.1.6", "sha256": "bbbb…"}}},
  "kept": {"nodes": {"stars": "2026-11-01"}}
}
```

### An error

A parser reports an error as this JSON:

```json
{"code": "csv-row-length", "line": 10, "message": "This row has 1 value, and the header has 2."}
```

## Cell positions

Beside the notebook, a reader gives each cell's place in the file, in the order of the cells, so a tool
can report a problem inside a cell's source on its file line. The positions are not part of the model,
and no fixture holds them.

| Key          | Meaning                                                                          |
| ------------ | -------------------------------------------------------------------------------- |
| `name`       | The cell's name.                                                                 |
| `line`       | The line of its fence or marker, or of its first block for prose with no marker. |
| `sourceLine` | The physical file line its source starts on.                                     |

Data header decoding can add source line breaks and change UTF-16 column widths. The reference
reader includes an optional `sourceMapping` for these transformations. Use
`mapCellSourceRange(position, range)` to map a decoded cell range to physical file coordinates,
instead of adding `sourceLine` to a data range. Its input and output use 1-based lines and UTF-16
columns, with an exclusive end. Other cells keep the linear mapping. Compiler and CLI cell-relative
ranges still refer to the plain decoded source.

## Conformance

`conformance/` holds the fixtures. Each case is a `<case>.typerion.md` file, plus one of these:

- `<case>.expected.json`: the parser must read the file and produce this model.
- `<case>.error.json`: the parser must refuse the file with this error.

A parser passes a case when:

- For an expected case, its model deep-equals the fixture. Object key order doesn't matter. Array
  order does.
- For an error case, its `code` and `line` equal the fixture's. The `message` is the reference
  wording, which a parser should use but need not match.
- For an expected case, writing the notebook, reading it back, and comparing the two models gives
  the same model apart from `warnings`. Writing it a second time gives the same bytes as the first.

Cases named `library-*` are notebooks from Typerion's library, as its writer wrote them. A writer must
write each back byte for byte. `crlf-line-endings`, `lone-cr-line-endings`, `byte-order-mark` and
`error-nul-byte` are kept byte for byte by `conformance/.gitattributes`. No formatter may touch the
fixtures, since a Markdown formatter rewrites what they test.

## Compatibility with files Typerion already wrote

This version reads every file an earlier version wrote as that version did, apart from these:

- **A lone CR now ends a line.** An earlier version kept a lone CR (`\r`) as text, so a cell source that held one
  now reads with an LF in its place.
- **A byte-order mark is dropped,** where an earlier version refused the file as having no front matter.
- **Errors give the line they're about,** where an earlier version gave line 2 for any front matter error and the
  fence's line for a TOML error.
- **A front matter key or lock package named `__proto__`, `constructor` or `prototype` is refused,**
  where an earlier version dropped it silently.
- **Prose with no marker skips names given later in the file,** where an earlier version refused the later name
  as a duplicate. A file an earlier version read names its prose the same way.
- **Lock entries sort by code point, lowercase first,** where an earlier version sorted by the runtime's locale.
  Every lock an earlier version wrote keeps its order.
- **Metadata names use the common percent encoding and `%` empty-name token.** A literal `%20`
  name writes as `%2520`. There is no legacy decoding fallback. Empty raw list entries and ignored
  type suffixes, such as `set="a  b"` and `types="b:date:x"`, are errors rather than alternate spellings.

## Open question

The lock drops what it doesn't read in some places. Extra keys in an entry, such as
`module = "yaml"`, a table under `[resolved]` that isn't an ecosystem, and a `resolved` that isn't
a table are all lost on write, while other unknown tables are kept. The fixtures don't pin this
behavior, and a reader keeps it as it is. Preserving these values needs a place in the lock model
for each, and a writer for any TOML value inside an inline table.
