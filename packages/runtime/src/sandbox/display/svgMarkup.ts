/*
 * An SVG document from notebook code, as the nodes a display frame shows. The frame runs only Typerion's
 * own code, so the markup draws but never runs: no script, no handler, and no link or animation that
 * would run one. The display page's policy keeps it from reaching other hosts, and this holds without
 * it.
 */

/*
 * Constants.
 */

/** Elements that run code, load a document or a resource, or change how the frame resolves its URLs. */
const BLOCKED_ELEMENTS: ReadonlySet<string> = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'fencedframe',
  'embed',
  'object',
  'portal',
  'base',
  'meta',
  'link',
  'template'
]);

/**
 * SVG's animation elements, which can set an attribute such as `href` to a value of their own, or set
 * another animation's `attributeName` to one.
 */
const ANIMATION_ELEMENTS: ReadonlySet<string> = new Set([
  'animate',
  'set',
  'animatetransform',
  'animatemotion'
]);

/** Attributes whose value a browser follows as a URL. */
const URL_ATTRIBUTES: ReadonlySet<string> = new Set(['href', 'src', 'action', 'formaction', 'data']);

/** What an animation may never target, whatever case or blanks its name is written with. */
const UNANIMATABLE_ATTRIBUTES: ReadonlySet<string> = new Set([
  ...URL_ATTRIBUTES,
  'xlink:href',
  'attributename'
]);

/** Elements that draw a picture from their URL, which may be a picture's own data. */
const IMAGE_ELEMENTS: ReadonlySet<string> = new Set(['image', 'feimage']);

/** A raster picture's data, which draws and never runs. */
const RASTER_DATA_PATTERN = /^data:image\/(png|jpeg|gif|webp)[;,]/i;

/** A URL that runs code where it's followed, or holds a document of its own. */
const UNSAFE_URL_PATTERN = /^(javascript|vbscript|data):/i;

/** A browser drops control characters and spaces around a URL, and tabs and newlines in it. */
const LAST_IGNORED_CODE_POINT = 0x20;

/**
 * Parsed in a template, whose content is inert: nothing in it runs, loads or fires while it's read.
 * @sideEffect Parses the markup in `page`.
 */
export function parseSvgMarkup(markup: string, page: Document): DocumentFragment {
  const template = page.createElement('template');
  template.innerHTML = markup;
  const {content} = template;
  for (const element of content.querySelectorAll('*')) {
    if (checkIsBlocked(element)) {
      element.remove();
      continue;
    }
    // Copied, since the attributes are live and a removal would skip the next.
    for (const attribute of Array.from(element.attributes)) {
      if (checkIsUnsafe(element, attribute)) {
        element.removeAttributeNode(attribute);
      }
    }
  }
  return content;
}

/*
 * Helpers.
 */

function checkIsBlocked(element: Element): boolean {
  const name = element.localName.toLowerCase();
  if (BLOCKED_ELEMENTS.has(name)) {
    return true;
  }
  const target = dropIgnored(element.getAttribute('attributeName') ?? '').toLowerCase();
  return ANIMATION_ELEMENTS.has(name) && (UNANIMATABLE_ATTRIBUTES.has(target) || target.startsWith('on'));
}

/** A handler, or a URL that isn't a link within the figure or a picture's own data. */
function checkIsUnsafe(element: Element, attribute: Attr): boolean {
  const name = attribute.localName.toLowerCase();
  if (name.startsWith('on')) {
    return true;
  }
  if (!URL_ATTRIBUTES.has(name)) {
    return false;
  }
  const url = dropIgnored(attribute.value);
  const elementName = element.localName.toLowerCase();
  // A link goes only to a part of the figure, so a click never takes the frame elsewhere.
  if (elementName === 'a') {
    return !url.startsWith('#');
  }
  if (IMAGE_ELEMENTS.has(elementName) && RASTER_DATA_PATTERN.test(url)) {
    return false;
  }
  return UNSAFE_URL_PATTERN.test(url);
}

/** The text without what a browser ignores in a URL or an attribute's name. */
function dropIgnored(text: string): string {
  return Array.from(text)
    .filter(character => (character.codePointAt(0) ?? 0) > LAST_IGNORED_CODE_POINT)
    .join('');
}
