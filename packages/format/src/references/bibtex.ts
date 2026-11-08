import type {BibtexProblem, ParsedBibtex, SourceRecord} from '#/types/references.ts';

/*
 * Types.
 */

type BibtexEntry = ParsedBibtex['entries'][number];
type Field = {readonly name: string; readonly raw: string};
type EntryResult =
  | {readonly entry: BibtexEntry | undefined; readonly end: number}
  | {readonly problem: BibtexProblem; readonly end: number};

/*
 * Constants.
 */

/** Matches the citation keys read by pandoc, including punctuation inside the key. */
const CITATION_KEY_PATTERN = /^[A-Za-z0-9_](?:[\w:.#$%&+?<>~/-]*\w)?$/;
const COMMENT_TYPE = 'comment';
const UNSUPPORTED_TYPES: ReadonlySet<string> = new Set(['string', 'preamble']);

/** Most specific publication field first. */
const VENUE_FIELDS = [
  'journal',
  'journaltitle',
  'booktitle',
  'publisher',
  'institution',
  'organization',
  'school',
  'howpublished'
] as const;
const LICENCE_FIELDS = ['licence', 'license'] as const;

const ACCENT_MARKS: Readonly<Record<string, string>> = {
  '"': '̈',
  "'": '́',
  '`': '̀',
  '^': '̂',
  '~': '̃',
  '=': '̄',
  '.': '̇',
  c: '̧',
  u: '̆',
  v: '̌',
  H: '̋'
};
const LETTER_COMMANDS: Readonly<Record<string, string>> = {
  ss: 'ß',
  o: 'ø',
  O: 'Ø',
  aa: 'å',
  AA: 'Å',
  ae: 'æ',
  AE: 'Æ',
  oe: 'œ',
  OE: 'Œ',
  l: 'ł',
  L: 'Ł',
  i: 'ı'
};
const DATE_YEAR_LENGTH = 4;

/*
 * Helpers.
 */

/** Read references and diagnostics with UTF-16 spans into the unchanged source. */
export function parseBibtex(text: string): ParsedBibtex {
  // Local cursors and append-only buffers avoid copying parsed prefixes during each scan.
  const entries: BibtexEntry[] = [];
  const problems: BibtexProblem[] = [];
  const seenKeys = new Set<string>();
  let index = text.indexOf('@');
  while (index !== -1) {
    const result = readEntry(text, index);
    if ('problem' in result) {
      problems.push(result.problem);
    } else if (result.entry !== undefined) {
      const {entry} = result;
      if (seenKeys.has(entry.record.key)) {
        problems.push({
          from: entry.keyFrom,
          to: entry.keyTo,
          message: `Another entry already has the key "${entry.record.key}".`
        });
      } else {
        seenKeys.add(entry.record.key);
        entries.push(entry);
      }
    }
    index = text.indexOf('@', Math.max(result.end, index + 1));
  }
  return {entries, problems};
}

function readEntry(text: string, start: number): EntryResult {
  const typeMatch = /@\s*([A-Za-z]+)\s*([{(])/y;
  typeMatch.lastIndex = start;
  const head = typeMatch.exec(text);
  if (head === null || head[1] === undefined || head[2] === undefined) {
    const lineEnd = findLineEnd(text, start);
    return {problem: {from: start, to: lineEnd, message: 'An entry starts "@type{key,".'}, end: lineEnd};
  }
  const type = head[1].toLowerCase();
  const close = head[2] === '{' ? '}' : ')';
  const bodyStart = start + head[0].length;
  const bodyEnd = findEntryClose(text, bodyStart, head[2], close, type);
  if (bodyEnd === undefined) {
    return {
      problem: {from: start, to: text.length, message: `This entry has no closing "${close}".`},
      end: text.length
    };
  }
  const end = bodyEnd + 1;
  if (type === COMMENT_TYPE) {
    return {entry: undefined, end};
  }
  if (UNSUPPORTED_TYPES.has(type)) {
    return {
      problem: {from: start, to: end, message: `"@${type}" isn't supported. Write each value out in full.`},
      end
    };
  }
  return readEntryBody(text, start, bodyStart, bodyEnd, end);
}

function readEntryBody(
  text: string,
  start: number,
  bodyStart: number,
  bodyEnd: number,
  end: number
): EntryResult {
  const comma = text.indexOf(',', bodyStart);
  const keyEnd = comma === -1 || comma > bodyEnd ? bodyEnd : comma;
  const rawKey = text.slice(bodyStart, keyEnd);
  const key = rawKey.trim();
  const keyFrom = bodyStart + rawKey.indexOf(key);
  const keyTo = keyFrom + key.length;
  if (!CITATION_KEY_PATTERN.test(key)) {
    const to = key === '' ? bodyStart : keyTo;
    return {
      problem: {
        from: key === '' ? start : keyFrom,
        to,
        message:
          key === ''
            ? 'This entry needs a key, as in "@misc{hyg, …}".'
            : `"${key}" can't be a key. Use letters, digits and "_", with ":", "-" or "/" inside.`
      },
      end
    };
  }
  const fields = readFields(text, keyEnd + 1, bodyEnd);
  if ('problem' in fields) {
    return {problem: fields.problem, end};
  }
  const record = computeRecord(key, fields.fields);
  if (record === undefined) {
    return {problem: {from: keyFrom, to: keyTo, message: `"${key}" needs a title.`}, end};
  }
  return {entry: {record, from: start, to: end, keyFrom, keyTo}, end};
}

function readFields(
  text: string,
  from: number,
  to: number
): {readonly fields: readonly Field[]} | {readonly problem: BibtexProblem} {
  const fields: Field[] = [];
  let index = from;
  while (index < to) {
    index = skipSpaceAndCommas(text, index, to);
    if (index >= to) {
      break;
    }
    const nameMatch = /([A-Za-z][\w-]*)\s*=\s*/y;
    nameMatch.lastIndex = index;
    const name = nameMatch.exec(text);
    if (name === null || name[1] === undefined || nameMatch.lastIndex > to) {
      return {
        problem: {from: index, to: findLineEnd(text, index, to), message: 'A field reads "name = {value}".'}
      };
    }
    const value = readValue(text, nameMatch.lastIndex, to);
    if (value === undefined) {
      return {
        problem: {
          from: index,
          to: findLineEnd(text, index, to),
          message: `"${name[1]}" needs a value in braces or quotes.`
        }
      };
    }
    fields.push({name: name[1].toLowerCase(), raw: value.raw});
    index = value.end;
  }
  return {fields};
}

/** Preserve inner braces until author splitting, including across concatenated values. */
function readValue(text: string, start: number, limit: number): {raw: string; end: number} | undefined {
  const parts: string[] = [];
  let index = start;
  for (;;) {
    const part = readValuePart(text, index, limit);
    if (part === undefined) {
      return undefined;
    }
    parts.push(part.raw);
    index = skipSpace(text, part.end, limit);
    if (text[index] !== '#') {
      return {raw: parts.join(''), end: index};
    }
    index = skipSpace(text, index + 1, limit);
  }
}

function readValuePart(text: string, start: number, limit: number): {raw: string; end: number} | undefined {
  const first = text[start];
  if (first === '{' || first === '"') {
    const close = findValueClose(text, start);
    return close === undefined || close >= limit
      ? undefined
      : {raw: text.slice(start + 1, close), end: close + 1};
  }
  const bare = /[\w.:/-]+/y;
  bare.lastIndex = start;
  const match = bare.exec(text);
  return match === null || bare.lastIndex > limit ? undefined : {raw: match[0], end: bare.lastIndex};
}

function computeRecord(key: string, fields: readonly Field[]): SourceRecord | undefined {
  const byName = new Map(fields.map(field => [field.name, field.raw]));
  const rawTitle = byName.get('title');
  const title = rawTitle === undefined ? '' : cleanValue(rawTitle);
  if (title === '') {
    return undefined;
  }
  const read = (name: string) => {
    const raw = byName.get(name);
    return raw === undefined ? undefined : cleanValue(raw);
  };
  const authors = byName.get('author') ?? byName.get('editor');
  const venueField = VENUE_FIELDS.find(name => byName.has(name));
  const licenceField = LICENCE_FIELDS.find(name => byName.has(name));
  return {
    key,
    authors: authors === undefined ? [] : splitAuthors(authors),
    title,
    year: read('year') ?? read('date')?.slice(0, DATE_YEAR_LENGTH),
    venue: venueField === undefined ? undefined : read(venueField),
    url: readLinkValue(byName.get('url')),
    doi: readLinkValue(byName.get('doi')),
    licence: licenceField === undefined ? undefined : read(licenceField),
    note: read('note')
  };
}

/** Link identifiers use BibTeX escapes without display typography. */
function readLinkValue(raw: string | undefined): string | undefined {
  return raw?.replace(/\\([#$%&_{}\\])/g, '$1').trim();
}

function splitAuthors(raw: string): readonly string[] {
  return splitAtDepthZero(raw, /\s+and\s+/y)
    .map(name => name.trim())
    .filter(name => name !== '')
    .map(name => {
      if (name.startsWith('{') && findClose(name, 1, '{', '}') === name.length - 1) {
        return cleanValue(name);
      }
      const [last, ...rest] = splitAtDepthZero(name, /\s*,\s*/y);
      if (rest.length === 0 || last === undefined) {
        return cleanValue(name);
      }
      // "Last, Jr, First" puts the suffix after the whole name.
      const first = rest.at(-1) ?? '';
      const suffix = rest.length > 1 ? rest.slice(0, -1).join(' ') : '';
      return cleanValue([first, last, suffix].filter(part => part !== '').join(' '));
    });
}

/** `separator` must be sticky so nested braces protect organization names and commas. */
function splitAtDepthZero(text: string, separator: RegExp): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let partStart = 0;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
    } else if (depth === 0) {
      separator.lastIndex = index;
      const match = separator.exec(text);
      if (match !== null && match[0] !== '') {
        parts.push(text.slice(partStart, index));
        index += match[0].length;
        partStart = index;
        continue;
      }
    }
    index += 1;
  }
  parts.push(text.slice(partStart));
  return parts;
}

function cleanValue(raw: string): string {
  return raw
    .replace(/\\([a-zA-Z]+)\b\s?|\\([^a-zA-Z\s])\s*(?:\{([a-zA-Z])\}|([a-zA-Z]))?/g, resolveCommand)
    .replace(/\\([cuvH])\s*\{([a-zA-Z])\}/g, (_, mark: string, letter: string) =>
      `${letter}${ACCENT_MARKS[mark] ?? ''}`.normalize('NFC')
    )
    .replace(/[{}]/g, '')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/~/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveCommand(
  whole: string,
  word: string | undefined,
  symbol: string | undefined,
  bracedLetter: string | undefined,
  letter: string | undefined
): string {
  if (word !== undefined) {
    const command = Object.hasOwn(LETTER_COMMANDS, word) ? LETTER_COMMANDS[word] : undefined;
    return command ?? whole;
  }
  if (symbol === undefined) {
    return whole;
  }
  const target = bracedLetter ?? letter;
  const mark = ACCENT_MARKS[symbol];
  if (mark !== undefined && target !== undefined) {
    return `${target}${mark}`.normalize('NFC');
  }
  // Control symbols preserve following whitespace, unlike control words.
  return whole.slice(1);
}

function findEntryClose(
  text: string,
  from: number,
  open: string,
  close: string,
  entryType: string
): number | undefined {
  if (open === '(' && entryType !== COMMENT_TYPE) {
    return findParenthesisClose(text, from);
  }
  return findClose(text, from, open, close);
}

function findParenthesisClose(text: string, from: number): number | undefined {
  let depth = 1;
  for (let index = from; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '{' || char === '"') {
      const end = findValueClose(text, index);
      if (end === undefined) {
        return undefined;
      }
      index = end;
      continue;
    }
    if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return undefined;
}

function findValueClose(text: string, from: number): number | undefined {
  return text[from] === '{' ? findClose(text, from + 1, '{', '}') : findQuoteClose(text, from + 1);
}

function findClose(text: string, from: number, open: string, close: string): number | undefined {
  let depth = 1;
  for (let index = from; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\\') {
      index += 1;
    } else if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return undefined;
}

function findQuoteClose(text: string, from: number): number | undefined {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const char = text[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
    } else if (char === '"' && depth === 0) {
      return index;
    }
  }
  return undefined;
}

function skipSpace(text: string, from: number, limit: number): number {
  let index = from;
  while (index < limit && /\s/.test(text[index] ?? '')) {
    index += 1;
  }
  return index;
}

function skipSpaceAndCommas(text: string, from: number, limit: number): number {
  let index = from;
  while (index < limit && /[\s,]/.test(text[index] ?? '')) {
    index += 1;
  }
  return index;
}

function findLineEnd(text: string, from: number, limit = text.length): number {
  const newline = text.indexOf('\n', from);
  return Math.min(newline === -1 ? text.length : newline, limit);
}
