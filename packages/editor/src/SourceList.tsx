import {computeReferenceLink, formatReferenceParts} from '@typerionlabs/format/references';
import type {SourceRecord} from '@typerionlabs/format/references';
import {computeTextMarkId} from '@typerionlabs/format/text-targets';
import {Link, NativeButton} from '@typerionlabs/ui';
import {useId} from 'react';

import {sectionHeading} from '#/lib/sectionHeading.ts';
import {parseIsSafeTextUrl} from '#/textUrls.ts';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Cited sources in notebook order, with focus targets shared by prose and the citation registry. */
export function SourceList({
  citations,
  idPrefix,
  className,
  onBackToCitation
}: {
  readonly citations: readonly {readonly number: number; readonly source: SourceRecord}[];
  readonly idPrefix?: string;
  readonly className?: string;
  /** Returns focus to the citation chosen by the notebook, without URL navigation. */
  readonly onBackToCitation: (number: number) => void;
}) {
  const headingId = useId();
  if (citations.length === 0) {
    return undefined;
  }
  return (
    <section className={cx(sourcesSection, className)} aria-labelledby={headingId}>
      <h2 className={cx(sectionHeading, sourcesHeading)} id={headingId}>
        Sources
      </h2>
      <ol className={sourceList}>
        {citations.map(({number, source}) => (
          <li
            className={sourceItem}
            key={source.key}
            value={number}
            id={computeTextMarkId('source', number, idPrefix)}
            tabIndex={-1}
          >
            <ReferenceText source={source} />{' '}
            <NativeButton
              variant="quiet"
              size="sm"
              aria-label={`Back to where the text cites source ${number}`}
              onPress={() => onBackToCitation(number)}
            >
              ↩
            </NativeButton>
            {source.note !== undefined && <span className={sourceNote}>{source.note}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The shared formatter includes the licence. Only the title is a link. */
function ReferenceText({source}: {source: SourceRecord}) {
  const {before, title, after} = formatReferenceParts(source);
  const link = computeReferenceLink(source);
  return (
    <>
      {before}
      {link !== undefined && parseIsSafeTextUrl(link) ? (
        <Link variant="prose" href={link}>
          {title}
        </Link>
      ) : (
        title
      )}
      {after}
    </>
  );
}

/*
 * Styles.
 */

const sourcesSection = css({color: 'text'});

const sourcesHeading = css({marginBottom: 'cell.block'});

const sourceList = css({
  paddingInlineStart: 'notebook.cells',
  listStyleType: 'decimal',
  fontSize: 'note',
  lineHeight: 'body',
  overflowWrap: 'anywhere'
});

const sourceItem = css({
  '&:focus-visible': {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'focusRing.offset'
  }
});

const sourceNote = css({display: 'block', color: 'text.muted'});
