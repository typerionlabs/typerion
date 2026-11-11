/**
 * Queries a pre-run SQL check refuses, each for a reason binding could read a file, fetch a URL, change
 * the database or run a second statement, or because it reads a table that isn't a stand-in. Both sides
 * of the check refuse every one: the editor before it sends a query, and the sandbox before it prepares
 * one.
 */
export const FORGED_SQL_QUERIES: readonly string[] = [
  "select * from 'https://example.com/stars.csv'",
  "select * from read_csv('https://example.com/stars.csv')",
  "select * from cell.missions, read_parquet('stars.parquet')",
  "select * from cell.missions where target in (select name from read_json('https://example.com/a.json'))",
  "attach 'https://example.com/stars.duckdb' as stars",
  "copy (select * from cell.missions) to 'missions.csv'",
  "select * from cell.missions; copy cell.missions to 'missions.csv'",
  'install httpfs',
  'with recent as (select * from cell.missions) select * from recent',
  'select * from cell.planets'
];
