---
typerion: 1
title: "Reader-selected files"
summary: "Read your own table, text or photo in the browser without uploading it."
preview: "palette"
---

<!-- cell intro -->
Read a file you choose from your device with TypeScript, Python or R.
These examples assume you know how to import another cell's exports and display a table or chart.
Choose a CSV or TSV in a language example below to replace its sample table.

Use **Choose a file** or drop a file on the control.
The examples read it in your browser without uploading it, and reloading clears the choice.
These are reader-selected files, not attached data files or files fetched from a URL.

The table and photo examples show samples until you choose a file.
The text example has no sample and waits for your choice.

<!-- cell csv-intro -->
## Read the result

### A table

Each language has its own file control.
Until you choose a CSV or TSV, it shows the sample of monthly rain in Bergen.

Each example displays a table, a bar chart and a SQL summary.
The chart uses the first column for labels and the first numeric column for bar heights.
It shows at most 60 rows.
An empty table or a table without a numeric column produces a message instead of a chart.

Try a file with columns `label,amount` and two rows, `First,3` and `Second,7`.
Expect two bars and a summary of both columns.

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
#### TypeScript

`file` returns a signal containing the browser's `File`.
Check `isEmpty` to use the sample before a choice.
Once a file is chosen, read it with `.get()` and parse its text with d3-dsv.
The filename's `.tsv` extension selects tabs rather than commas.

```ts {#ts-csv read="code output"}
import {csvParse, tsvParse} from 'd3-dsv';
import {file} from 'typerion:input';
import {table} from 'typerion:view';
import {rows as sample} from 'cell:sample';

export const csv = file({accept: ['.csv', '.tsv']});

type Row = Readonly<Record<string, unknown>>;

// Match the other examples' missing-value handling while preserving nonnumeric text.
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

// A sample keeps the table visible before a file is chosen.
export const rows: readonly Row[] = csv.isEmpty ? sample : await readRows(csv.get());

table(rows);
```

```ts {#ts-chart read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:ts-csv';

// Limit the chart to a readable number of rows even when the file is large.
const BARS = 60;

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
-- Summarize the columns without assuming their names.
select column_name as column, column_type as type, min, max, approx_unique as distinct,
  null_percentage as blank
from (summarize select * from cell.ts_csv.rows)
```

<!-- cell summary-reading -->
DuckDB's `summarize` describes each column in the imported table.
Here `distinct` is an approximate count of distinct values, and `blank` is the percentage of missing values.
A `blank` value of `0` means no values are missing.


<!-- cell py-intro -->
#### Python

`ui.file` returns a path-like file that pandas can read directly, or `None` before a choice.
The example uses the sample when no file is chosen.
Pandas detects commas or tabs, and `convert_dtypes()` preserves integers in columns with missing values.

```py {#py-csv read="code output"}
import pandas as pd
import typerion.input as ui
from typerion.view import table
from cell.sample import rows

csv = ui.file(accept=['.csv', '.tsv'])

# Detect the separator and preserve integer columns even when some values are missing.
frame = pd.read_csv(csv, sep=None, engine='python').convert_dtypes() if csv else pd.DataFrame(rows)

table(frame)

__all__ = ['frame']
```

```py {#py-chart read="code output"}
import matplotlib.pyplot as plt
import pandas as pd
from typerion.view import chart
from cell.py_csv import frame

# Limit the chart to a readable number of rows even when the file is large.
BARS = 60
shown = frame.head(BARS)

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
#### R

`typerion::file` returns a path that `read.csv` can read, or `NULL` before a choice.
The example uses the sample when no file is chosen.
The file's `$name`, `$size` and `$type` describe it.
The filename's `.tsv` extension selects tabs rather than commas.

```r {#r-csv read="code output"}
csv <- typerion::file(accept = c(".csv", ".tsv"))

# A sample keeps the table visible before a file is chosen.
#' @export
frame <- if (is.null(csv)) {
  cell.sample::rows
} else {
  # Treat empty fields as missing values, as the other examples do.
  read.csv(csv, sep = if (endsWith(csv$name, ".tsv")) "\t" else ",", na.strings = c("", "NA"))
}

typerion::table(frame)
```

```r {#r-chart read="code output"}
# Limit the chart to a readable number of rows even when the file is large.
bars <- 60
shown <- head(cell.r_csv::frame, bars)

measure <- names(shown)[vapply(shown, is.numeric, logical(1))][1]

if (nrow(shown) == 0) {
  cat("This table has no rows to chart.\n")
} else if (is.na(measure)) {
  cat("This table has no column of numbers to chart.\n")
} else {
  par(mar = c(3, 4, 1, 1))
  barplot(shown[[measure]], names.arg = as.character(shown[[1]]), ylab = measure)
}
```

```sql {#r-summary columns="column:text type:text min:text? max:text? distinct:number blank:number" read="code output"}
select column_name as column, column_type as type, min, max, approx_unique as distinct,
  null_percentage as blank
from (summarize select * from cell.r_csv.frame)
```

<!-- cell text-intro -->
## Use it in another cell

### Count words in a text file

Choose a text file to count all its words.
The table lists the ten most frequent words of at least four characters, ignoring case.
The sentence below reads the exported `wordCount`.
Try `Rain rain sunshine and clouds.` to get five words, with `rain` counted twice.

This example has no sample.
Calling `.get()` on an empty TypeScript file control waits for a file, so the word count waits too.

```ts {#words read="code output"}
import {file} from 'typerion:input';
import {table} from 'typerion:view';

export const notes = file({accept: ['.txt', '.md']});

/** Exclude short words such as "the" and "and" from the frequency table, not the total count. */
const SHORTEST = 4;
const SHOWN = 10;

// An empty control pauses here until a file is chosen.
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
Total words: ${cell.words.wordCount}.

<!-- cell palette-intro -->
## Try a change

### Find a photo's colors

The Python example starts with a sample cat.
Use **Choose a photo** to replace it with a JPEG, PNG or WebP photo.
On a phone, the file control may also offer a camera.

Move **Colors** to change how many colors Pillow uses to redraw the image.
The swatches list those colors, with the most common first.

## Limits

A photo with fewer colors than requested produces fewer swatches and a note.
The example resizes large photos before finding their colors, so it describes the resized image.
Your file choice lasts only until you reload the page.

```py {#palette read="code output"}
import base64
import io

from PIL import Image
import typerion.input as ui
from typerion.view import svg

# Limit the chooser to image formats this example can open with Pillow.
photo = ui.file(accept=['image/jpeg', 'image/png', 'image/webp'])
MOST = 12
colors = ui.slider(min=2, max=MOST, value=6, step=1, label='Colors')

SWATCH = 64
GAP = 8
PER_ROW = 6
# Enlarge small images without blurring their pixels.
SMALLEST = 160

# A sample keeps the photo visible before a file is chosen.
image = Image.open(photo or '/data/cat.webp').convert('RGBA')
image.thumbnail((420, 420))
asked = round(colors)

# Fully transparent pixels should not add a background color to the palette.
opacity = image.getchannel('A')
rgb = image.convert('RGB')
showing = [pixel for pixel, alpha in zip(rgb.getdata(), opacity.getdata()) if alpha > 0] or list(rgb.getdata())
strip = Image.new('RGB', (len(showing), 1))
strip.putdata(showing)
redrawn = rgb.quantize(palette=strip.quantize(colors=asked), dither=Image.Dither.NONE)

# Rank the colors actually used, which may be fewer than requested.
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

# Reserve space for the largest palette so moving the slider does not shift the page.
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
