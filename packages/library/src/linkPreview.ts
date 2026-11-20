/*
 * What a page's head tells a link preview: its Open Graph tags and its canonical address. Platforms that
 * unfurl a link run no JavaScript, so these are in the server's HTML, and every address is absolute.
 */

/*
 * Types.
 */

/** A link preview's picture: a library notebook's card, by its path on the app's own origin. */
export type PreviewCard = {
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly type: 'image/webp';
  readonly alt: string;
};

/** A `<meta>` tag a page's head carries, by its Open Graph `property` or its `name`. */
export type PreviewMetaTag =
  | {readonly property: string; readonly content: string}
  | {readonly name: string; readonly content: string};

/** A page's link-preview head, in the mutable arrays a router's `head` takes. */
export type LinkPreviewHead = {
  meta: PreviewMetaTag[];
  links: {readonly rel: 'canonical'; readonly href: string}[];
};

/*
 * Helpers.
 */

/**
 * A page's link preview: `og:type`, `og:title`, `og:description` when it has a summary, `og:url`, its
 * picture when it has a `card`, and its canonical link. `path` is the page's own address. Any query or
 * fragment is dropped, so an address that marks a definition never becomes the page's canonical one.
 * `origin` must be one the caller trusts, such as its configured public origin, since it becomes the
 * address every platform and search engine takes as the page's own. With none, the head is empty rather
 * than relative.
 */
export function computeLinkPreviewHead(
  page: {
    readonly title: string;
    readonly summary: string;
    readonly path: string;
    readonly card: PreviewCard | undefined;
  },
  origin: string | undefined
): LinkPreviewHead {
  if (origin === undefined) {
    return {meta: [], links: []};
  }
  const url = new URL(new URL(page.path, origin).pathname, origin).href;
  return {
    meta: [
      {property: 'og:type', content: 'article'},
      {property: 'og:title', content: page.title},
      ...computeDescriptionMeta(page.summary),
      {property: 'og:url', content: url},
      ...computeCardMeta(page.card, origin)
    ],
    links: [{rel: 'canonical', href: url}]
  };
}

/** A summary as a preview's description. An empty one gives no description rather than a blank. */
function computeDescriptionMeta(summary: string): PreviewMetaTag[] {
  if (summary === '') {
    return [];
  }
  return [{property: 'og:description', content: summary}];
}

/** The tags of a page's picture, which a page with none leaves out. */
function computeCardMeta(card: PreviewCard | undefined, origin: string): PreviewMetaTag[] {
  if (card === undefined) {
    return [];
  }
  return [
    {property: 'og:image', content: new URL(card.path, origin).href},
    {property: 'og:image:width', content: `${card.width}`},
    {property: 'og:image:height', content: `${card.height}`},
    {property: 'og:image:type', content: card.type},
    {property: 'og:image:alt', content: card.alt},
    {name: 'twitter:card', content: 'summary_large_image'}
  ];
}
