import {describe, expect, it} from 'vitest';

import {
  readRTableCompletions,
  readRTableHover,
  readRTableSignatureHelp,
  resolveRTableCompletion
} from '#/rTableLanguage.ts';

/*
 * Tests.
 */

describe('R table authoring', () => {
  it('completes only the trusted namespace helper without auto-importing', () => {
    const source = 'typerion::ta';
    const result = readRTableCompletions(source, source.length);
    expect(result?.from).toBe('typerion::'.length);
    expect(result?.items.map(item => item.label)).toEqual(['table']);
    const item = result?.items[0];
    expect(item?.source).toBeUndefined();
    expect(resolveRTableCompletion(source, {label: 'table'})).toBeUndefined();
  });

  it('tracks nested multiline arguments and named parameter precedence', () => {
    const source = 'typerion::table(\n data = transform(x, a = c(1, 2)),\n key = "id",\n select = ';
    expect(readRTableSignatureHelp(source, source.length)?.signatures[0].activeParameter).toBe(1);
    expect(readRTableCompletions(source, source.length)?.items.map(item => item.label)).toEqual([
      'NULL',
      'one',
      'many'
    ]);
    const positional = 'typerion::table(x, ';
    expect(readRTableSignatureHelp(positional, positional.length)?.signatures[0].activeParameter).toBe(1);
  });

  it('ignores commas inside strings, comments, backticks and raw strings', () => {
    const source = 'typerion::table(list("a,b", `c,d`, r"--(e,f)--"), # comma,\n ';
    expect(readRTableSignatureHelp(source, source.length)?.signatures[0].activeParameter).toBe(1);
  });

  it('replaces a quoted mode including its closing quote while filtering from its content', () => {
    const source = 'typerion::table(x, select = "ma")';
    const offset = source.indexOf('ma') + 2;
    const result = readRTableCompletions(source, offset);
    const many = result?.items.find(item => item.label === 'many');
    expect(result?.from).toBe(source.indexOf('ma'));
    expect(many?.edit).toEqual({
      from: source.indexOf('"'),
      to: source.lastIndexOf('"') + 1,
      insert: '"many"'
    });
    expect(result?.items.find(item => item.label === 'NULL')?.edit.insert).toBe('NULL');
    expect(result?.items.some(item => item.label === 'none')).toBe(false);
  });

  it('offers unused named arguments but never guesses key values', () => {
    const source = 'typerion::table(data = x, ';
    expect(readRTableCompletions(source, source.length)?.items.map(item => item.label)).toEqual([
      'select',
      'key'
    ]);
    const key = 'typerion::table(x, select = "one", key = ';
    expect(readRTableCompletions(key, key.length)).toBeUndefined();
  });

  it('keeps following code when completing an unfinished string', () => {
    const source = "typerion::table(x, select = 'ma)\nimportant <- 1";
    const offset = source.indexOf('ma') + 2;
    const many = readRTableCompletions(source, offset)?.items.find(item => item.label === 'many');
    if (many === undefined) {
      throw new Error('The mode completion is missing.');
    }
    const changed = source.slice(0, many.edit.from) + many.edit.insert + source.slice(many.edit.to);
    expect(changed).toBe('typerion::table(x, select = "many")\nimportant <- 1');
  });

  it('offers a named parameter after positional data without duplicating its existing equals sign', () => {
    const source = 'typerion::table(x, sel = NULL)';
    const offset = source.indexOf('sel') + 3;
    const result = readRTableCompletions(source, offset);
    expect(result?.items.map(item => item.label)).toEqual(['select', 'key']);
    const select = result?.items.find(item => item.label === 'select');
    if (select === undefined) {
      throw new Error('The parameter completion is missing.');
    }
    const changed = source.slice(0, select.edit.from) + select.edit.insert + source.slice(select.edit.to);
    expect(changed).toBe('typerion::table(x, select = NULL)');
  });

  it('keeps equality expressions positional and recognizes a commented namespace', () => {
    const source = 'typerion:: # package helper\n table(x == y, ';
    expect(readRTableSignatureHelp(source, source.length)?.signatures[0].activeParameter).toBe(1);
    const helper = readRTableHover(source, source.indexOf('table'));
    expect(helper && source.slice(helper.from, helper.to)).toBe('table');
  });

  it('ignores other calls, namespaces, comments and strings', () => {
    for (const source of [
      'base::table(x, ',
      'other::table(x, ',
      'table(x, ',
      '# typerion::',
      '"typerion::'
    ]) {
      expect(readRTableCompletions(source, source.length)).toBeUndefined();
      expect(readRTableSignatureHelp(source, source.length)).toBeUndefined();
    }
  });

  it('provides helper and parameter hover and exact signature spans', () => {
    const source = 'typerion::table(x, select = "many")';
    const helper = readRTableHover(source, source.indexOf('table'));
    expect(helper && source.slice(helper.from, helper.to)).toBe('table');
    const parameter = readRTableHover(source, source.indexOf('select'));
    expect(parameter && source.slice(parameter.from, parameter.to)).toBe('select');
    const signature = readRTableSignatureHelp(source, source.indexOf('many'))?.signatures[0];
    expect(signature?.activeParameter).toBe(1);
    expect(signature?.parameters.map(span => signature.label.slice(span.from, span.to))).toEqual([
      'data',
      'select = NULL',
      'key = NULL'
    ]);
  });

  it('reserves named arguments after the cursor before classifying a positional key', () => {
    const source = 'typerion::table(df, "id", select = "one")';
    const offset = source.indexOf('id') + 1;
    expect(readRTableCompletions(source, offset)).toBeUndefined();
    expect(readRTableSignatureHelp(source, offset)?.signatures[0].activeParameter).toBe(2);
  });

  it('replaces the token to the right of the cursor instead of duplicating it', () => {
    const source = 'typerion::table(df, select = "ma")';
    const offset = source.indexOf('"');
    expect(applyOfferedCompletion(source, offset, 'many')).toBe('typerion::table(df, select = "many")');
    const helper = 'typerion::ta';
    expect(applyOfferedCompletion(helper, helper.indexOf('ta'), 'table')).toBe('typerion::table');
  });

  it('preserves comments and the existing assignment when completing a parameter', () => {
    const source = 'typerion::table(df, sel # selection\n = NULL)';
    const offset = source.indexOf('sel') + 3;
    expect(applyOfferedCompletion(source, offset, 'select')).toBe(
      'typerion::table(df, select # selection\n = NULL)'
    );
  });

  it('matches unique named prefixes before assigning remaining positional arguments', () => {
    const source = 'typerion::table(df, s = "one", "id")';
    const offset = source.indexOf('id') + 1;
    expect(readRTableCompletions(source, offset)).toBeUndefined();
    expect(readRTableSignatureHelp(source, offset)?.signatures[0].activeParameter).toBe(2);
    const mode = 'typerion::table(df, s = "ma")';
    expect(applyOfferedCompletion(mode, mode.indexOf('ma') + 2, 'many')).toBe(
      'typerion::table(df, s = "many")'
    );
  });
});

/*
 * Helpers.
 */

function applyOfferedCompletion(source: string, offset: number, label: string): string {
  const completion = readRTableCompletions(source, offset)?.items.find(item => item.label === label);
  if (completion === undefined) {
    throw new Error(`Missing R completion: ${label}`);
  }
  return source.slice(0, completion.edit.from) + completion.edit.insert + source.slice(completion.edit.to);
}
