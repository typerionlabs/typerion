import {formatConstantSource, formatUnit, formatValue} from '#/formatting.ts';
import type {ConstantDefinition, ConstantsSet, SourceRecord} from '#/types/constants.ts';

/** Renders catalog values, language import examples and cited sources as Markdown. */
export function writeConstantsMarkdown(
  set: ConstantsSet,
  options: {readonly pageUrl: string; readonly suggestLine?: string}
): string {
  const example = set.constants[0]?.name;
  const path = `${set.workspace}/${set.name}`;
  const dotted = `${set.workspace}.${set.name}`;
  const imports =
    example === undefined
      ? []
      : [
          '## Import',
          '',
          `- TypeScript: \`import {${example}} from 'typerion:${path}';\``,
          `- Python: \`from typerion.${dotted} import ${example}\``,
          `- R: \`typerion.${dotted}::${example}\``,
          ''
        ];
  const sources = set.sources.length === 0 ? [] : ['', '## Sources', '', ...set.sources.map(writeSource)];
  const suggestion = options.suggestLine === undefined ? [] : ['', options.suggestLine];
  return [
    `# ${set.title}`,
    '',
    `> ${set.summary}`,
    '',
    `The page: ${options.pageUrl}`,
    '',
    ...imports,
    '## Constants',
    '',
    'Values are the exact numbers cells import. A blank unit is a dimensionless value.',
    '',
    '| Name | Value | Unit | Meaning | Source |',
    '| --- | --- | --- | --- | --- |',
    ...set.constants.map(writeConstantRow),
    ...sources,
    ...suggestion,
    ''
  ].join('\n');
}

/*
 * Helpers.
 */

function writeConstantRow(constant: ConstantDefinition): string {
  const provenance = formatConstantSource(constant);
  const source = constant.cites === undefined ? provenance : `${provenance} [${constant.cites}]`;
  const cells = [
    `\`${constant.name}\``,
    formatValue(constant.value),
    formatUnit(constant.unit),
    constant.description,
    source
  ];
  return `| ${cells.map(cell => cell.replaceAll('|', String.raw`\|`)).join(' | ')} |`;
}

function writeSource(source: SourceRecord): string {
  const authors = formatAuthors(source.authors);
  const prefix = authors === '' ? '' : `${authors} `;
  const title = endSentence(source.title);
  const link = referenceLink(source);
  const linked = link === undefined ? title : `[${title}](${link})`;
  const venue = source.venue === undefined ? '' : ` ${endSentence(source.venue)}`;
  const license = source.licence === undefined ? '' : ` ${endSentence(source.licence)}`;
  const note = source.note === undefined ? '' : ` ${source.note}`;
  return `- [${source.key}] ${prefix}(${source.year ?? 'n.d.'}). ${linked}${venue}${license}${note}`;
}

function referenceLink(source: SourceRecord): string | undefined {
  if (source.url !== undefined) {
    return source.url;
  }
  return source.doi === undefined ? undefined : `https://doi.org/${source.doi}`;
}

function endSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

function formatAuthors(authors: readonly string[]): string {
  if (authors.length > 3 || authors.at(-1) === 'others') {
    return `${authors[0] ?? ''} et al.`;
  }
  return new Intl.ListFormat('en', {type: 'conjunction'}).format(authors);
}
