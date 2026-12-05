import {ReservedCardGrid, SHOWN_THEME_EXPRESSION} from '@typerionlabs/ui';
import {useId} from 'react';
import type {ComponentType} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

export type IndexSection = {
  readonly id?: string;
  readonly heading: string;
  readonly cards: readonly {
    readonly href: string;
    readonly title: string;
    readonly summary: string;
    /**
     * Where the card's preview picture is served, in each theme:
     * its file, and a `srcset` that also offers a smaller copy.
     */
    readonly preview?:
      | Readonly<Record<'light' | 'dark', {readonly src: string; readonly srcSet: string}>>
      | undefined;
  }[];
};

/*
 * Constants.
 */

/** The size a preview is drawn at, which holds its shape before it arrives. */
const PREVIEW_SIZE = {width: 1200, height: 630};

/**
 * The width a card is drawn at: two to a row from a desktop width, where the page's measure caps it, and
 * one to a row below that, capped at a phone's width.
 */
const PREVIEW_SIZES = '(min-width: 1024px) 576px, 360px';

const PREVIEW_THEMES = ['light', 'dark'] as const;

/** The cards a first row holds at a desktop width, which a reader sees before scrolling. */
const FIRST_ROW_CARD_COUNT = 2;

/*
 * Components.
 */

/**
 * Everything a front page lists, by section in the order given, one card each. A section with no cards
 * isn't shown, so a heading never stands over nothing. `Script` runs the first row's preload as the
 * server's markup arrives.
 */
export function LibraryIndex({
  sections,
  Script
}: {
  readonly sections: readonly IndexSection[];
  readonly Script: ComponentType<{children: string}>;
}) {
  const shown = sections.filter(section => section.cards.length > 0);
  return (
    <div className={sectionsStyle}>
      <Script>{computeCardPreloadScript(shown)}</Script>
      {shown.map(section => (
        <IndexSectionView key={section.heading} section={section} />
      ))}
    </div>
  );
}

function IndexSectionView({section}: {readonly section: IndexSection}) {
  const headingId = useId();
  return (
    <section id={section.id} className={sectionStyle} aria-labelledby={headingId}>
      <h2 id={headingId} className={heading}>
        {section.heading}
      </h2>
      <ReservedCardGrid
        cards={section.cards.map(card => ({
          href: card.href,
          title: card.title,
          description: card.summary,
          preview: card.preview === undefined ? undefined : <CardPreview preview={card.preview} />
        }))}
      />
    </section>
  );
}

/**
 * A card's preview in each theme, of which the page's own shows. Each loads only once shown and near the
 * screen, so a reader downloads one theme's. The card's title names it, so the picture is decorative.
 */
function CardPreview({preview}: {readonly preview: NonNullable<IndexSection['cards'][number]['preview']>}) {
  return (
    <>
      <img
        className={lightPreview}
        src={preview.light.src}
        srcSet={preview.light.srcSet}
        sizes={PREVIEW_SIZES}
        alt=""
        loading="lazy"
        decoding="async"
        {...PREVIEW_SIZE}
      />
      <img
        className={darkPreview}
        src={preview.dark.src}
        srcSet={preview.dark.srcSet}
        sizes={PREVIEW_SIZES}
        alt=""
        loading="lazy"
        decoding="async"
        {...PREVIEW_SIZE}
      />
    </>
  );
}

/*
 * Styles.
 */

/** Hidden in the dark theme, whether the reader chose it or their system did and they chose neither. */
const lightPreview = css({
  _dark: {display: 'none'},
  _osDark: {':root:not(.light) &': {display: 'none'}}
});

/** The other way round. */
const darkPreview = css({
  display: 'none',
  _dark: {display: 'block'},
  _osDark: {':root:not(.light) &': {display: 'block'}}
});
const sectionsStyle = css({display: 'flex', flexDirection: 'column', gap: 'page.gap'});

const sectionStyle = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'libraryIndex.gap',
  scrollMarginBlockStart: '{sizes.cellScrollClearance}'
});

const heading = css({
  margin: 'none',
  fontFamily: 'heading',
  fontWeight: 'heading',
  fontSize: 'libraryIndex.heading',
  lineHeight: 'libraryIndex.heading',
  narrowDown: {fontSize: 'libraryIndex.heading.narrow'},
  textWrap: 'balance'
});

/*
 * Helpers.
 */

/**
 * The script that starts the first row's previews, in the theme the page shows, at high priority. Their
 * pictures load lazily, so the hidden theme's is never fetched, and a lazy picture waits for layout, which
 * on a phone comes after the page's code. The first row is what a reader sees first, so it doesn't wait.
 */
function computeCardPreloadScript(shown: readonly IndexSection[]): string {
  const firstRow = (shown[0]?.cards ?? []).slice(0, FIRST_ROW_CARD_COUNT);
  const srcSets = Object.fromEntries(
    PREVIEW_THEMES.map(theme => [
      theme,
      firstRow.flatMap(card => (card.preview === undefined ? [] : [card.preview[theme].srcSet]))
    ])
  );
  return `(${preloadPictures.toString()})(${JSON.stringify(srcSets)}[${SHOWN_THEME_EXPRESSION}], ${JSON.stringify(PREVIEW_SIZES)});`;
}

/**
 * Self-contained, since the inline script embeds its source.
 * @sideEffect Adds a high-priority image preload to `<head>` for each `srcset`.
 */
function preloadPictures(srcSets: readonly string[], sizes: string): void {
  for (const srcSet of srcSets) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    link.fetchPriority = 'high';
    link.imageSrcset = srcSet;
    link.imageSizes = sizes;
    document.head.append(link);
  }
}
