import type {SourceRecord} from '@typerionlabs/format/references';
import {computeTextMarkId} from '@typerionlabs/format/text-targets';

import {ReadCodeBlock} from '#/ReadCodeBlock.tsx';
import {SourceList} from '#/SourceList.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** One named value as a reader sees it, its value already written with its unit. */
export type ConstantEntry = {
  readonly name: string;
  readonly value: string;
  readonly description: string;
  /** Where the value comes from, in words. */
  readonly source: string;
  /** The key of the source it cites, among `sources`. */
  readonly cites?: string;
};

/*
 * Constants.
 */

/** The repository formatter's line width, so the import reads as it would in a formatted file. */
const PRINT_WIDTH = 110;

/*
 * Components.
 */

/**
 * A set of named values as a reader sees it: how to import them, then each value with its unit and
 * source, and the sources those rest on, numbered in the order the values first cite them.
 */
export function ConstantsArticle({
  specifier,
  constants,
  sources
}: {
  /** What a notebook imports the set by, such as `typerion:constants/math`. */
  readonly specifier: string;
  readonly constants: readonly ConstantEntry[];
  readonly sources: readonly SourceRecord[];
}) {
  const citations = computeCitations(constants, sources);
  const numbers = new Map(citations.map(citation => [citation.source.key, citation.number]));
  return (
    <>
      <ReadCodeBlock source={formatImport(constants, specifier)} language="ts" />
      <ul className={list} aria-label="Constants">
        {constants.map(constant => {
          const number = constant.cites === undefined ? undefined : numbers.get(constant.cites);
          return (
            <li className={card} key={constant.name}>
              <code className={name}>{constant.name}</code>
              <code className={value}>{constant.value}</code>
              <p className={description}>{constant.description}</p>
              <p className={meta}>
                Source: {constant.source}
                {number !== undefined && (
                  <>
                    {' '}
                    <a
                      className={citation}
                      id={computeCitationId(constant.name)}
                      href={`#${computeTextMarkId('source', number)}`}
                      aria-label={`Source ${number}`}
                    >
                      [{number}]
                    </a>
                  </>
                )}
              </p>
            </li>
          );
        })}
      </ul>
      <SourceList
        citations={citations}
        className={sourcesStyle}
        onBackToCitation={number => {
          const citing = constants.find(
            constant => constant.cites !== undefined && numbers.get(constant.cites) === number
          );
          if (citing !== undefined) {
            document.getElementById(computeCitationId(citing.name))?.focus();
          }
        }}
      />
    </>
  );
}

/*
 * Styles.
 */

const list = css({
  listStyle: 'none',
  margin: 'none',
  padding: 'none',
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, token(sizes.card.min)), 1fr))',
  gap: 'cardGrid.gap'
});

/** Name and value share the first row. The value wraps under the name when both are long. */
const card = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: 'card.inline',
  rowGap: 'card.gap',
  paddingBlock: 'card.block',
  paddingInline: 'card.inline',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'card'
});

const name = css({fontFamily: 'code', fontWeight: 'card.title'});

const value = css({
  marginInlineStart: 'auto',
  fontFamily: 'code',
  fontSize: 'card.description',
  color: 'accent'
});

const description = css({flexBasis: 'fill', margin: 'none', fontSize: 'card.description', color: 'text'});

const meta = css({flexBasis: 'fill', margin: 'none', fontSize: 'caption', color: 'text.muted'});

/** A value's citation rises as a footnote's number does, as it does in prose. */
const citation = css({
  fontSize: 'caption',
  verticalAlign: 'super',
  lineHeight: 'none',
  color: 'accent',
  // Underlined as every link in an article's prose is, so it never reads as a link by its color alone.
  textDecoration: 'underline',
  textUnderlineOffset: 'underlineOffset',
  _nativeHover: {textDecorationThickness: '{borderWidths.underline}'}
});

const sourcesStyle = css({
  paddingBlockStart: 'card.block',
  borderBlockStartWidth: 'control',
  borderBlockStartStyle: 'solid',
  borderBlockStartColor: 'border'
});

/*
 * Helpers.
 */

/**
 * The sources the values cite, numbered by the first value to cite each.
 * @throws On a key `sources` lacks, so a value never shows without the source it names.
 */
function computeCitations(
  constants: readonly ConstantEntry[],
  sources: readonly SourceRecord[]
): readonly {readonly number: number; readonly source: SourceRecord}[] {
  const keys = new Set(constants.flatMap(constant => (constant.cites === undefined ? [] : [constant.cites])));
  return [...keys].map((key, index) => {
    const source = sources.find(candidate => candidate.key === key);
    if (source === undefined) {
      throw new Error(`A constant cites "${key}", which the set's sources don't have.`);
    }
    return {number: index + 1, source};
  });
}

/** The import a formatter would write: one line if it fits, otherwise one name per line. */
function formatImport(constants: readonly ConstantEntry[], specifier: string): string {
  const names = constants.map(constant => constant.name);
  const oneLine = `import {${names.join(', ')}} from '${specifier}';`;
  if (oneLine.length <= PRINT_WIDTH) {
    return oneLine;
  }
  return `import {\n${names.map(entry => `  ${entry}`).join(',\n')}\n} from '${specifier}';`;
}

function computeCitationId(constantName: string): string {
  return `cites-${constantName}`;
}
