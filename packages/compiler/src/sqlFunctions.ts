/*
 * Types.
 */

/** A function most queries reach for: its name, how it's called, and what it gives. */
export type SqlFunction = {readonly name: string; readonly call: string; readonly gives: string};

/*
 * Constants.
 */

/**
 * The functions a SQL cell's editor offers as typed and explains on hover. DuckDB has hundreds more,
 * which all work.
 */
export const SQL_FUNCTIONS: readonly SqlFunction[] = [
  {name: 'count', call: 'count(x)', gives: 'How many rows have a value of `x`. `count(*)` counts every row.'},
  {name: 'sum', call: 'sum(x)', gives: 'The total of `x`, leaving out blanks.'},
  {name: 'avg', call: 'avg(x)', gives: 'The mean of `x`, leaving out blanks.'},
  {
    name: 'min',
    call: 'min(x)',
    gives: 'The smallest value of `x`, the earliest date, or the first text in order.'
  },
  {
    name: 'max',
    call: 'max(x)',
    gives: 'The largest value of `x`, the latest date, or the last text in order.'
  },
  {
    name: 'round',
    call: 'round(x, digits)',
    gives: '`x` rounded to `digits` decimal places, or to a whole number without them.'
  },
  {name: 'abs', call: 'abs(x)', gives: 'The size of `x`, without its sign.'},
  {name: 'coalesce', call: 'coalesce(a, b, …)', gives: 'The first of its values that isn’t blank.'},
  {
    name: 'cast',
    call: 'cast(x as type)',
    gives: '`x` as another type, such as `cast(year as text)` or `cast(mass as integer)`.'
  },
  {name: 'lower', call: 'lower(text)', gives: 'The text in lowercase.'},
  {name: 'upper', call: 'upper(text)', gives: 'The text in uppercase.'},
  {name: 'length', call: 'length(text)', gives: 'How many characters the text has.'},
  {name: 'year', call: 'year(date)', gives: 'The year of a date, as a number.'},
  {
    name: 'date_trunc',
    call: "date_trunc('month', date)",
    gives: "The date at the start of its year, month, week, day or hour: `date_trunc('year', launched)`."
  },
  {
    name: 'string_agg',
    call: "string_agg(text, ', ')",
    gives: 'The texts of a group, joined with the separator.'
  },
  {name: 'list', call: 'list(x)', gives: 'The values of `x` in a group, as one list.'},
  {name: 'median', call: 'median(x)', gives: 'The middle value of `x`.'},
  {
    name: 'stddev',
    call: 'stddev(x)',
    gives: 'How far the values of `x` spread from their mean, as a sample’s standard deviation.'
  },
  {
    name: 'row_number',
    call: 'row_number() over (order by x)',
    gives: 'Each row’s place in its window, from 1.'
  },
  {
    name: 'rank',
    call: 'rank() over (order by x)',
    gives: 'Each row’s rank in its window. Ties share a rank, and the next rank skips past them.'
  }
];

/*
 * Helpers.
 */

/** A function's docs as Markdown: its call, then what it gives. */
export function describeSqlFunction(fn: SqlFunction): string {
  return `\`${fn.call}\`\n\n${fn.gives}`;
}
