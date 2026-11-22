---
typerion: 1
title: "Files"
summary: "A reader's own file, read in the browser by each language's own tools."
preview: "palette"
---

<!-- cell intro -->
Read a reader's CSV, text file or photo with TypeScript, Python or R. The examples assume you know
how to import another cell and draw a table or chart in your language.

Choose a file or drop it on a file control. These examples read it in your browser without uploading
it, and a reload clears the choice.

<!-- cell csv-intro -->
## A table of your own

Each language has its own file control. Choose a CSV or TSV in the example you want to try.
Until you do, it uses a bundled sample of monthly rain in Bergen.

Each example shows the table, a chart and a SQL summary. The chart uses the first column for labels
and the first numeric column for bars, showing at most 60 rows.
If the table has no rows or no numeric column, the example prints a message instead.

Try a file with columns `label,amount` and two rows, `First,3` and `Second,7`.
The chart should show two bars, and the summary should describe both columns.

```csv {#sample key=month read=""}
month,rain_mm,rainy_days
Jan,251,20
Feb,192,17
Mar,193,19
Apr,121,15
May,103,14
Jun,113,14
Jul,141,15
Aug,190,17
Sep,242,19
Oct,253,20
Nov,262,20
Dec,265,21
```

<!-- cell ts-intro -->
### TypeScript

`file` returns a signal holding the browser's `File`. Check `isEmpty` to use the sample until a file
is chosen, then read the file with `.get()` and parse its text with d3-dsv.

```ts {#ts-csv read="code output"}
import {csvParse, tsvParse} from 'd3-dsv';
import {file} from 'typerion:input';
import {table} from 'typerion:view';
import {rows as sample} from 'cell:sample';

export const csv = file({accept: ['.csv', '.tsv']});

type Row = Readonly<Record<string, unknown>>;

// A number as a number and a blank as nothing, as pandas and R read a CSV, and the rest as text.
function readValue(text: string): number | string | null {
  if (text.trim() === '') {
    return null;
  }
  const number = Number(text);
  return Number.isFinite(number) ? number : text;
}

async function readRows(chosen: File): Promise<readonly Row[]> {
  const parse = chosen.name.endsWith('.tsv') ? tsvParse : csvParse;
  return parse(await chosen.text(), row =>
    Object.fromEntries(Object.entries(row).map(([name, text]) => [name, readValue(text ?? '')]))
  );
}

// The sample stands in until the reader chooses a file.
export const rows: readonly Row[] = csv.isEmpty ? sample : await readRows(csv.get());

table(rows);
```

```ts {#ts-chart read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:ts-csv';

// A bar for each of the first rows, as many as the chart has room for, however long the file.
const BARS = 60;

// The first column along the bottom, and the first column of numbers up the side, blanks and all.
const columns = Object.keys(rows[0] ?? {});
const label = columns[0] ?? '';
const measure = columns.find(
  column =>
    rows.some(row => typeof row[column] === 'number') &&
    rows.every(row => row[column] === null || typeof row[column] === 'number')
);

if (rows.length === 0) {
  console.log('This table has no rows to chart.');
} else if (measure === undefined) {
  console.log('This table has no column of numbers to chart.');
} else {
  chart({
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    data: {values: rows.slice(0, BARS)},
    height: 220,
    mark: 'bar',
    encoding: {
      x: {field: label, type: 'nominal', sort: null},
      y: {field: measure, type: 'quantitative'}
    }
  });
}
```

```sql {#ts-summary columns="column:text type:text min:text? max:text? distinct:number blank:number" read="code output"}
-- DuckDB's summarize describes every column of a table, whatever its columns are.
select column_name as column, column_type as type, min, max, approx_unique as distinct,
  null_percentage as blank
from (summarize select * from cell.ts_csv.rows)
```

<!-- cell summary-reading -->
DuckDB's `summarize` describes each column. Here `distinct` is an approximate count and `blank` is
the percentage of missing values, so `0` means no values are missing.


<!-- cell py-intro -->
### Python

`ui.file` returns a path-like file that pandas can read directly, or `None` before a choice.
This example detects commas or tabs and keeps nullable whole-number columns as integers.

```py {#py-csv read="code output"}
import pandas as pd
import typerion.input as ui
from typerion.view import table
from cell.sample import rows

csv = ui.file(accept=['.csv', '.tsv'])

# The sample stands in until the reader chooses a file. sep=None tells commas from tabs, and
# convert_dtypes keeps a column of whole numbers whole when one of them is blank.
frame = pd.read_csv(csv, sep=None, engine='python').convert_dtypes() if csv else pd.DataFrame(rows)

table(frame)

__all__ = ['frame']
```

```py {#py-chart read="code output"}
import matplotlib.pyplot as plt
import pandas as pd
from typerion.view import chart
from cell.py_csv import frame

# A bar for each of the first rows, as many as the chart has room for, however long the file.
BARS = 60
shown = frame.head(BARS)

# The first column along the bottom, and the first column of numbers up the side.
numbers = [column for column in shown.columns if pd.api.types.is_numeric_dtype(shown[column])]

if shown.empty:
    print('This table has no rows to chart.')
elif not numbers:
    print('This table has no column of numbers to chart.')
else:
    label, measure = shown.columns[0], numbers[0]
    figure, axes = plt.subplots(figsize=(7, 3))
    axes.bar(shown[label].astype(str), shown[measure].astype(float))
    axes.set_ylabel(measure)
    chart(figure)
```

```sql {#py-summary columns="column:text type:text min:text? max:text? distinct:number blank:number" read="code output"}
select column_name as column, column_type as type, min, max, approx_unique as distinct,
  null_percentage as blank
from (summarize select * from cell.py_csv.frame)
```

<!-- cell r-intro -->
### R

`typerion::file` returns a path that `read.csv` can read, or `NULL` before a choice.
Its `$name`, `$size` and `$type` describe the file. Here the filename's `.tsv` extension selects tabs.

```r {#r-csv read="code output"}
csv <- typerion::file(accept = c(".csv", ".tsv"))

# The sample stands in until the reader chooses a file.
#' @export
frame <- if (is.null(csv)) {
  cell.sample::rows
} else {
  # A blank is missing, as pandas and d3 read one.
  read.csv(csv, sep = if (endsWith(csv$name, ".tsv")) "\t" else ",", na.strings = c("", "NA"))
}

typerion::table(frame)
```

```r {#r-chart read="code output"}
# A bar for each of the first rows, as many as the chart has room for, however long the file.
bars <- 60
shown <- head(cell.r_csv::frame, bars)

# The first column along the bottom, and the first column of numbers up the side.
measure <- names(shown)[vapply(shown, is.numeric, logical(1))][1]

if (nrow(shown) == 0) {
  cat("This table has no rows to chart.\n")
} else if (is.na(measure)) {
  cat("This table has no column of numbers to chart.\n")
} else {
  typerion::chart({
    par(mar = c(3, 4, 1, 1))
    barplot(shown[[measure]], names.arg = as.character(shown[[1]]), ylab = measure)
  })
}
```

```sql {#r-summary columns="column:text type:text min:text? max:text? distinct:number blank:number" read="code output"}
select column_name as column, column_type as type, min, max, approx_unique as distinct,
  null_percentage as blank
from (summarize select * from cell.r_csv.frame)
```

<!-- cell text-intro -->
## Words in a text

Choose a text file to count all its words and list the ten most frequent words of at least four
characters. Try `Rain rain sunshine and clouds.`: the count is five, and `rain` appears twice.

This example has no sample. Calling `.get()` on an empty TypeScript file control waits for a file,
so the dependent text waits too.

```ts {#words read="code output"}
import {file} from 'typerion:input';
import {table} from 'typerion:view';

export const notes = file({accept: ['.txt', '.md']});

/** Words of this many letters or more are counted, so "the" and "and" don't fill the table. */
const SHORTEST = 4;
const SHOWN = 10;

// Reading a file that isn't chosen yet waits for one, so this needs no check.
const words = (await notes.get().text()).toLowerCase().match(/\p{L}[\p{L}'’]*/gu) ?? [];
export const wordCount = words.length;

const counts = new Map<string, number>();
for (const word of words.filter(each => each.length >= SHORTEST)) {
  counts.set(word, (counts.get(word) ?? 0) + 1);
}
table(
  [...counts]
    .toSorted(([, first], [, second]) => second - first)
    .slice(0, SHOWN)
    .map(([word, times]) => ({word, times}))
);
```

<!-- cell word-count -->
Words in it: ${cell.words.wordCount}.

<!-- cell palette-intro -->
## The colors of a photo

Choose a JPEG, PNG or WebP photo, or take one on a phone, to find its main colors.
Move **Colors** to change how many colors Pillow uses to redraw it. Until you choose a photo,
the example uses the sample cat.

```py {#palette read="code output"}
import base64
import io

from PIL import Image
import typerion.input as ui
from typerion.view import svg

# The kinds Pillow opens, so a phone hands over a JPEG rather than a photo in a kind it can't read.
photo = ui.file(accept=['image/jpeg', 'image/png', 'image/webp'])
MOST = 12
colors = ui.slider(min=2, max=MOST, value=6, step=1, label='Colors')

SWATCH = 64
GAP = 8
PER_ROW = 6
# A photo smaller than this on its longer side is drawn larger, each of its pixels a sharp square.
SMALLEST = 160

# The cat stands in until the reader chooses a photo.
image = Image.open(photo or '/data/cat.webp').convert('RGBA')
image.thumbnail((420, 420))
asked = round(colors)

# The colors come from the pixels that show, so a clear background is no color of its own.
opacity = image.getchannel('A')
rgb = image.convert('RGB')
showing = [pixel for pixel, alpha in zip(rgb.getdata(), opacity.getdata()) if alpha > 0] or list(rgb.getdata())
strip = Image.new('RGB', (len(showing), 1))
strip.putdata(showing)
redrawn = rgb.quantize(palette=strip.quantize(colors=asked), dither=Image.Dither.NONE)

# The colors it is drawn in, the most of the photo first, which a photo of few colors has fewer of.
counts = redrawn.histogram(mask=opacity)[:256]
inks = redrawn.getpalette()
used = sorted((index for index, count in enumerate(counts) if count > 0), key=lambda index: -counts[index])
hexes = ['#{:02x}{:02x}{:02x}'.format(*inks[index * 3 : index * 3 + 3]) for index in used]
found = len(hexes)
counted = f'{found} color' if found == 1 else f'{found} colors'
note = '' if found >= asked else f'This photo has {counted}.'

drawn = redrawn.convert('RGBA')
drawn.putalpha(opacity)
scale = -(-SMALLEST // max(drawn.size)) if max(drawn.size) < SMALLEST else 1
drawn = drawn.resize((drawn.width * scale, drawn.height * scale), Image.Resampling.NEAREST)
buffer = io.BytesIO()
drawn.save(buffer, format='PNG')
picture = base64.b64encode(buffer.getvalue()).decode()

# The room the most colors take, a full row wide, the rows they fill and a line under them, whatever the
# slider says, so the picture is drawn the same size at every count and nothing under it moves.
width, height = drawn.size
row_width = min(found, PER_ROW) * (SWATCH + GAP) - GAP
total_width = max(width, PER_ROW * (SWATCH + GAP) - GAP)
notes_top = height + GAP + -(-MOST // PER_ROW) * (SWATCH + 22)
total_height = notes_top + 24
swatches = '\n'.join(
    f'<g transform="translate({(total_width - row_width) / 2 + (index % PER_ROW) * (SWATCH + GAP)} '
    f'{height + GAP + (index // PER_ROW) * (SWATCH + 22)})">'
    f'<rect width="{SWATCH}" height="{SWATCH}" rx="6" fill="{hex}"/>'
    f'<text x="{SWATCH / 2}" y="{SWATCH + 15}" text-anchor="middle" font-size="12" fill="currentColor">{hex}</text></g>'
    for index, hex in enumerate(hexes)
)
said = f'<text x="{total_width / 2}" y="{notes_top + 16}" text-anchor="middle" font-size="13" fill="currentColor">{note}</text>' if note else ''
sharp = ' style="image-rendering: pixelated"' if scale > 1 else ''
svg(
    f'<svg viewBox="0 0 {total_width} {total_height}" width="{total_width}" role="img" '
    f'aria-label="The photo in {counted}: {", ".join(hexes)}">'
    f'<image href="data:image/png;base64,{picture}" x="{(total_width - width) / 2}" width="{width}" height="{height}"{sharp}/>'
    f'{swatches}{said}</svg>'
)
```

```toml {.lock}
[npm]
d3-dsv = "3.0.2"
```
