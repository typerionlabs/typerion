/*
 * The icons `Icon` draws, each the inner markup of a 24 by 24 drawing in `currentColor`, and each its
 * own export, so a page ships only the glyphs it draws. The drawings are Nucleo's, licensed to Greg
 * Linscheid for this repository. They come from Nucleo Sharp, whose outlines suit the type, and from
 * Nucleo core where a face must be filled. A site's logo comes from Nucleo's social-media family.
 */

import type {Glyph} from '#/Icon.tsx';

/*
 * Constants.
 */

/** Nucleo Sharp's `plus`. */
export const addGlyph: Glyph = (
  <>
    <path
      d="M3 12H21"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M12 3V21"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `arrow-down`. */
export const arrowDownGlyph: Glyph = (
  <>
    <path
      d="M12 2.99997V21V20.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M19 14L12 21L5 14"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `arrow-up`. */
export const arrowUpGlyph: Glyph = (
  <>
    <path
      d="M12 21V3.00003V3.50003"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M19 10L12 3L5 10"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `external-link`. */
export const externalLinkGlyph: Glyph = (
  <>
    <path
      d="M4.99991 21L14.9999 11L14.5 11.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M9 11H15V17" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M21 23H7.24414L9.24414 21H19V3H5V16.7598L3 18.7598V1H21V23Z" fill="currentColor" />
  </>
);

/** Bluesky's logo, Nucleo social-media's `bluesky`, drawn in a 32 by 32 box and scaled to fit. */
export const blueskyGlyph: Glyph = (
  <g transform="scale(0.75)" fill="currentColor">
    <path d="M23.931,5.298c-3.21,2.418-6.663,7.32-7.931,9.951-1.267-2.631-4.721-7.533-7.931-9.951-2.316-1.744-6.069-3.094-6.069,1.201,0,.857,.49,7.206,.778,8.237,.999,3.583,4.641,4.497,7.881,3.944-5.663,.967-7.103,4.169-3.992,7.372,5.908,6.083,8.492-1.526,9.154-3.476,.123-.36,.179-.527,.179-.379,0-.148,.057,.019,.179,.379,.662,1.949,3.245,9.558,9.154,3.476,3.111-3.203,1.671-6.405-3.992-7.372,3.24,.553,6.882-.361,7.881-3.944,.288-1.031,.778-7.38,.778-8.237,0-4.295-3.753-2.945-6.069-1.201Z" />
  </g>
);

/** Nucleo Sharp's `calendar`. */
export const calendarGlyph: Glyph = (
  <>
    <path d="M7 4V2" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M17 4V2" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M3 9H21" stroke="currentColor" strokeWidth="2" fill="none" />
    <path d="M3 4H21V21H3V4Z" stroke="currentColor" strokeWidth="2" fill="none" />
  </>
);

/** Nucleo Sharp's `check`. */
export const checkGlyph: Glyph = (
  <path
    d="M4.5 11.5L10 17L20 7"
    stroke="currentColor"
    strokeWidth="2"
    strokeMiterlimit="10"
    strokeLinecap="square"
    fill="none"
  />
);

/** Nucleo Sharp's `chevron-down-sm`. */
export const chevronDownGlyph: Glyph = (
  <path
    d="M16 10.5L12 14.5L8 10.5"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="square"
    fill="none"
  />
);

/** Nucleo Sharp's `chevron-right-sm`. */
export const chevronRightGlyph: Glyph = (
  <path
    d="M10.5 8L14.5 12L10.5 16"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="square"
    fill="none"
  />
);

/** Nucleo Sharp's `xmark`. */
export const closeGlyph: Glyph = (
  <>
    <path
      d="M20 4L4 20"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M4 4L20 20"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `code`. */
export const codeGlyph: Glyph = (
  <>
    <path
      d="M7.5 17.5L2 12L7.5 6.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M16.5 17.5L22 12L16.5 6.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `shape-circle`. */
export const circleGlyph: Glyph = (
  <path
    d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22Z"
    stroke="currentColor"
    strokeWidth="2"
    strokeMiterlimit="10"
    strokeLinecap="square"
    fill="none"
  />
);

/** Nucleo Sharp's `triangle-warning`. */
export const warningGlyph: Glyph = (
  <>
    <path
      d="M13.3201 3H10.6801L1.5 18.5L2.5 21H21.5L22.5 18.5L13.3201 3Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M12 17H12.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M12 13V9" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `cloud`. */
export const cloudGlyph: Glyph = (
  <path
    d="M18 20H13H6C3.23858 20 1 17.7614 1 15C1 12.2386 3.23858 10 6 10C6 6.68629 8.68629 4 12 4C15.3137 4 18 6.68629 18 10C20.7614 10 23 12.2386 23 15C23 17.7614 20.7614 20 18 20Z"
    stroke="currentColor"
    strokeWidth="2"
    fill="none"
  />
);

/** Nucleo Sharp's `copy`. */
export const copyGlyph: Glyph = (
  <>
    <path
      d="M7 17L7 3L21 3L21 17L7 17Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M3 7L3 21L17 21"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `trash`. */
export const deleteGlyph: Glyph = (
  <>
    <path d="M16 6V2H8V6" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M5 10V22H19V10" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M22 6H2" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `download`. */
export const downloadGlyph: Glyph = (
  <>
    <path d="M12 3L12 17V16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M8 13L12 17L16 13" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      d="M7 8H4L2.5 21H21.5L20 8H17"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `export`. */
export const exportGlyph: Glyph = (
  <>
    <path d="M12 15L12 2V3" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M8 6L12 2L16 6" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M7.75879 10H4V20H20V10H16.2363L18.2363 8H22V22H2V8H5.75879L7.75879 10Z" fill="currentColor" />
  </>
);

/** Nucleo Sharp's `image`. */
export const fileImageGlyph: Glyph = (
  <>
    <path
      d="M21 18L17 13H16L9.5 21"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      fill="none"
    />
    <path
      d="M12 9.5C12 10.8807 10.8807 12 9.5 12C8.11929 12 7 10.8807 7 9.5C7 8.11929 8.11929 7 9.5 7C10.8807 7 12 8.11929 12 9.5Z"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    />
    <path
      d="M3 21H21V3H3V21Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `file`. */
export const fileOtherGlyph: Glyph = (
  <>
    <path
      d="M8 18H16"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M8 14L11 14"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M12 2V10H4" stroke="currentColor" strokeWidth="2" fill="none" />
    <path d="M20 22V2H10.5919L4 8.58984V22H20Z" stroke="currentColor" strokeWidth="2" fill="none" />
  </>
);

/** Nucleo Sharp's `table`. */
export const fileTableGlyph: Glyph = (
  <>
    <path d="M8 4V20" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M22 9L2 9" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M22 15L2 15" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      d="M22 20L22 4L2 4L2 20L22 20Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `flag-7`. */
export const flagGlyph: Glyph = (
  <>
    <path
      d="M14 8H21L19 13L21 18H11V14"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M4 4H14V14H4" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M4 22V2" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/**
 * Hacker News's mark, which Nucleo lacks: Simple Icons' `ycombinator` (CC0), redrawn as Nucleo
 * social-media draws a logo, in a 26 unit square with corners of 2.889 and its Y at the family's stroke
 * weight. The mark is Y Combinator's trademark.
 */
export const hackerNewsGlyph: Glyph = (
  <g transform="scale(0.75)" fill="currentColor">
    <path
      d="M26.111,3H5.889c-1.595,0-2.889,1.293-2.889,2.889V26.111c0,1.595,1.293,2.889,2.889,2.889H26.111c1.595,0,2.889-1.293,2.889-2.889V5.889c0-1.595-1.293-2.889-2.889-2.889ZM9,7.75H12.4L16,13.95L19.6,7.75H23L17.5,17.15V24.25H14.5V17.15Z"
      fillRule="evenodd"
    />
  </g>
);

/** Nucleo Sharp's `eye-slash`. */
export const hiddenGlyph: Glyph = (
  <>
    <path
      d="M6.21011 17.8447C4.01419 16.5307 2.42621 14.7116 1.5 13.4534L1.5 10.5466C3.10536 8.3658 6.69879 4.5 12 4.5C14.2447 4.5 16.1832 5.1931 17.7942 6.1579"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      fill="none"
    />
    <path
      d="M9.52513 14.4749C8.15829 13.1081 8.15829 10.892 9.52513 9.52517C10.892 8.15833 13.108 8.15833 14.4749 9.52517"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    />
    <path d="M21.5 2.5L2.5 21.5" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      d="M20.9434 7.2998C21.9564 8.24208 22.7478 9.1963 23.3057 9.9541L23.5 10.2178V13.7812L23.3057 14.0459C21.658 16.2841 17.8038 20.5 12 20.5C10.6774 20.5 9.45352 20.2768 8.33301 19.9102L9.96094 18.2822C10.6069 18.4206 11.2863 18.5 12 18.5C16.6096 18.5 19.865 15.254 21.5 13.1162V10.8809C21.003 10.2313 20.3417 9.46462 19.5283 8.71484L20.9434 7.2998Z"
      fill="currentColor"
    />
  </>
);

/** Nucleo Sharp's `circle-info`. */
export const infoGlyph: Glyph = (
  <>
    <path
      d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M12 16V12H10"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M12 8.01V8" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo core's filled `circle-info`, since Sharp draws outlines alone. */
export const infoFilledGlyph: Glyph = (
  <path
    d="m12,1C5.935,1,1,5.935,1,12s4.935,11,11,11,11-4.935,11-11S18.065,1,12,1Zm1,17h-2v-6h-2v-2h2.5c.827,0,1.5.673,1.5,1.5v6.5Zm-1-9.5c-.689,0-1.25-.561-1.25-1.25s.561-1.25,1.25-1.25,1.25.561,1.25,1.25-.561,1.25-1.25,1.25Z"
    fill="currentColor"
  />
);

/** Nucleo Sharp's `laptop`. */
export const laptopGlyph: Glyph = (
  <>
    <path
      d="M21 13L21 3L3 3L3 13"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M23 21L23 17L17 17L16.2929 17.7071C16.1054 17.8946 15.851 18 15.5858 18L8.41421 18C8.149 18 7.89464 17.8946 7.70711 17.7071L7 17L1 17L1 21L23 21Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `link`. */
export const linkGlyph: Glyph = (
  <>
    <path
      d="M8.82222 8.81389C9.31607 8.32004 9.87563 7.93011 10.4726 7.64412L12.0235 9.19506C11.3694 9.37057 10.751 9.71353 10.2364 10.2281C8.67447 11.7902 8.67438 14.3229 10.2364 15.885L10.2371 15.8856L13.156 18.8128C14.7182 20.3737 17.2498 20.3731 18.8115 18.8114C20.3736 17.2493 20.3736 14.7167 18.8115 13.1546L18.6651 13.0082C18.8899 12.1654 18.9749 11.2942 18.9199 10.429L20.2278 11.7424C22.569 14.0857 22.5682 17.8831 20.2257 20.2256C17.8826 22.5687 14.0835 22.5688 11.7404 20.2256L11.7397 20.225L8.82153 17.2985C6.47912 14.9553 6.47944 11.1568 8.82222 8.81389Z"
      fill="currentColor"
    />
    <path
      d="M15.1819 15.182C14.6864 15.6775 14.1245 16.0676 13.5253 16.3538L11.9744 14.8029C12.6309 14.6278 13.2514 14.284 13.7677 13.7678C15.3298 12.2057 15.3298 9.673 13.7677 8.1109L10.8398 5.18304C9.27775 3.62094 6.74509 3.62094 5.18299 5.18304C3.62089 6.74514 3.62089 9.2778 5.18299 10.8399L5.33422 10.9911C5.10988 11.8318 5.02462 12.7011 5.07872 13.5641L3.76877 12.2541C1.42563 9.91096 1.42563 6.11197 3.76877 3.76883C6.11192 1.42568 9.91091 1.42568 12.2541 3.76883L15.1819 6.69669C17.5251 9.03984 17.5251 12.8388 15.1819 15.182Z"
      fill="currentColor"
    />
  </>
);

/** Nucleo Sharp's `loader`. */
export const loaderGlyph: Glyph = (
  <>
    <path
      opacity="0.5"
      d="M12 19V22"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M12 2V5" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      opacity="0.25"
      d="M5.005 11.995L2.005 11.995"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      opacity="0.75"
      d="M22.005 11.995L19.005 11.995"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      opacity="0.38"
      d="M7.05171 16.9462L4.93039 19.0675"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      opacity="0.88"
      d="M19.0725 4.92542L16.9512 7.04674"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      opacity="0.13"
      d="M7.05879 7.04669L4.93747 4.92537"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      opacity="0.63"
      d="M19.0796 19.0675L16.9583 16.9462"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `minus`. */
export const mixedGlyph: Glyph = (
  <path d="M3 12L21 12" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
);

/** Nucleo Sharp's `dots`. */
export const moreHorizontalGlyph: Glyph = (
  <>
    <path
      d="M12 11.995L12 11.9951"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M19 11.995L19 11.9951"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M5 11.995L5 11.9951" stroke="currentColor" strokeWidth="3" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `dots-vertical`. */
export const moreVerticalGlyph: Glyph = (
  <>
    <path d="M12 12H12.01" stroke="currentColor" strokeWidth="3" strokeLinecap="square" fill="none" />
    <path d="M12 5H12.01" stroke="currentColor" strokeWidth="3" strokeLinecap="square" fill="none" />
    <path d="M12 19H12.01" stroke="currentColor" strokeWidth="3" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `arrow-up-right`. */
export const newTabGlyph: Glyph = (
  <>
    <path
      d="M4 20L20 4L19.801 4.19902"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M13 4H20V11"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `chevron-right-sm`. */
export const nextGlyph: Glyph = chevronRightGlyph;

/** Nucleo Sharp's `window`. */
export const outputGlyph: Glyph = (
  <>
    <path
      d="M22 20L22 4L2 4L2 20L22 20Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M6 8H6.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M10 8H10.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `cube`. */
export const packageGlyph: Glyph = (
  <>
    <path d="M12 22.5V11" stroke="currentColor" strokeWidth="2" fill="none" />
    <path
      d="M22 6.57895L12 11L2 6.57895"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      fill="none"
    />
    <path
      d="M22 18.0789V5.92105L12 1.5L2 5.92105V18.0789L12 22.5L22 18.0789Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `media-pause`. */
export const pauseGlyph: Glyph = (
  <>
    <path d="M4 4V20H9V4H4Z" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M15 4V20H20V4H15Z" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `pin`. */
export const pinnedGlyph: Glyph = (
  <>
    <path
      d="M11.9966 17L11.9966 22"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M21 17H3L3 13L6 12L7 3H17L18 12L21 13V17Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `media-play`. */
export const playGlyph: Glyph = (
  <path d="M6 4V20L20 12L6 4Z" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
);

/** Nucleo Sharp's `eye`. */
export const previewGlyph: Glyph = (
  <>
    <path
      d="M12 4.5C17.3012 4.5 20.8946 8.3658 22.5 10.5466V13.4534C20.8946 15.6342 17.3012 19.5 12 19.5C6.69879 19.5 3.10536 15.6342 1.5 13.4534V10.5466C3.10536 8.3658 6.69879 4.5 12 4.5Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M15.5 12C15.5 13.933 13.933 15.5 12 15.5C10.067 15.5 8.5 13.933 8.5 12C8.5 10.067 10.067 8.5 12 8.5C13.933 8.5 15.5 10.067 15.5 12Z"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `chevron-left-sm`. */
export const previousGlyph: Glyph = (
  <path d="M13.5 16L9.5 12L13.5 8" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
);

/** Nucleo Sharp's `planet`. */
export const publishGlyph: Glyph = (
  <>
    <path
      d="M8.5 20.2941C9.57589 20.7487 10.7586 21 12 21C16.9706 21 21 16.9706 21 12C21 10.7586 20.7487 9.57589 20.2941 8.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      fill="none"
    />
    <path
      d="M8 13L8.00707 13.0071"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M19.8866 1.14819C20.6699 1.15646 21.4525 1.37371 22.0389 1.95972C22.7795 2.7003 22.9295 3.74268 22.8173 4.73804C22.7035 5.74612 22.307 6.88592 21.7196 8.07104C20.5399 10.451 18.4856 13.224 15.8524 15.8572C13.2192 18.4904 10.4462 20.5447 8.06628 21.7244C6.88125 22.3117 5.74128 22.7083 4.73328 22.822C3.73805 22.9342 2.69543 22.7842 1.95496 22.0437C1.368 21.4563 1.15106 20.672 1.14343 19.8875C1.13717 19.2406 1.27116 18.5382 1.50183 17.8123C1.95353 18.6272 2.50512 19.4016 3.16101 20.115C3.19744 20.3971 3.28778 20.5473 3.37 20.6296C3.49858 20.7582 3.80747 20.9139 4.50964 20.8347C5.1993 20.7568 6.10526 20.4643 7.17859 19.9324C9.31627 18.8727 11.9164 16.9651 14.4384 14.4431C16.9603 11.9211 18.8679 9.32106 19.9276 7.18335C20.4597 6.10992 20.752 5.20413 20.83 4.5144C20.9092 3.81194 20.7535 3.50337 20.6249 3.37476C20.5436 3.29352 20.3965 3.20307 20.121 3.16577C19.407 2.50847 18.6312 1.95623 17.8153 1.50366C18.5398 1.27411 19.241 1.1415 19.8866 1.14819Z"
      fill="currentColor"
    />
    <path
      d="M12 11C13.1046 11 14 10.1046 14 9C14 7.89543 13.1046 7 12 7C10.8954 7 10 7.89543 10 9C10 10.1046 10.8954 11 12 11Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M3.52344 5.47656L2 4.78409V4.21591L3.52344 3.52344L4.21591 2H4.78409L5.47656 3.52344L7 4.21591L7 4.78409L5.47656 5.47656L4.78409 7H4.5H4.21591L3.52344 5.47656Z"
      fill="currentColor"
    />
    <path
      d="M12 2C14.5753 2 16.9225 2.9753 18.6943 4.57324C18.6891 4.65135 18.6782 4.74616 18.6562 4.86035C18.5677 5.32133 18.34 5.93104 17.958 6.66504C16.492 5.02896 14.3671 4 12 4C10.9372 4 9.92571 4.20905 9 4.58398V2.45898C9.94786 2.16125 10.9557 2 12 2Z"
      fill="currentColor"
    />
    <path
      d="M4.58398 9C4.20905 9.92571 4 10.9372 4 12C4 14.3671 5.02889 16.4921 6.66504 17.958C5.93092 18.3401 5.32145 18.5677 4.86035 18.6562C4.7457 18.6783 4.65058 18.6891 4.57227 18.6943C2.97454 16.9226 2 14.5751 2 12C2 10.9557 2.16125 9.94786 2.45898 9H4.58398Z"
      fill="currentColor"
    />
  </>
);

/** Reddit's logo, Nucleo social-media's `reddit`, drawn in a 32 by 32 box and scaled to fit. */
export const redditGlyph: Glyph = (
  <g transform="scale(0.75)" fill="currentColor">
    <path d="M27.332,10.323c-1.07,0-2.055,.361-2.842,.967-2.143-1.326-4.848-2.16-7.807-2.271v-.013c0-1.983,1.474-3.629,3.386-3.9v-.003c.347,1.47,1.666,2.564,3.242,2.564,1.84,0,3.331-1.491,3.331-3.331s-1.491-3.331-3.331-3.331c-1.609,0-2.95,1.14-3.262,2.657-2.694,.289-4.798,2.574-4.798,5.343v.017c-2.93,.123-5.605,.957-7.729,2.274-.789-.611-1.779-.974-2.853-.974-2.578,0-4.668,2.09-4.668,4.668,0,1.871,1.099,3.483,2.688,4.228,.155,5.419,6.06,9.778,13.323,9.778s13.176-4.364,13.323-9.787c1.576-.75,2.666-2.357,2.666-4.217,0-2.578-2.09-4.668-4.668-4.668ZM7.334,17.952c.078-1.693,1.203-2.992,2.51-2.992s2.307,1.373,2.229,3.066c-.078,1.693-1.054,2.308-2.363,2.308s-2.453-.689-2.375-2.382Zm13.596,4.424c-.804,1.922-2.703,3.273-4.919,3.273s-4.114-1.351-4.919-3.273c-.095-.228,.061-.483,.306-.508,1.437-.145,2.991-.225,4.613-.225s3.175,.08,4.613,.225c.245,.025,.401,.28,.306,.508Zm1.384-2.043c-1.307,0-2.285-.614-2.363-2.308-.078-1.693,.92-3.066,2.229-3.066s2.433,1.299,2.51,2.992c.078,1.693-1.068,2.382-2.375,2.382Z" />
  </g>
);

/** Nucleo Sharp's `pen`. */
export const editGlyph: Glyph = (
  <path
    d="M7.99998 21L21.5 7.49999L16.5 2.50005L2.99998 16L2.99999 21L7.99998 21Z"
    stroke="currentColor"
    strokeWidth="2"
    strokeMiterlimit="10"
    strokeLinecap="square"
    fill="none"
  />
);

/** Nucleo Sharp's `pen`. */
export const renameGlyph: Glyph = editGlyph;

/** Nucleo Sharp's `arrow-rotate-anticlockwise`. */
export const resetGlyph: Glyph = (
  <>
    <path
      d="M12.2432 1C18.2069 1.00021 23 5.94835 23 12C23 18.0516 18.2069 22.9998 12.2432 23C7.94394 22.9998 4.25212 20.4235 2.52832 16.7227L4.23828 15.6543C5.60607 18.8149 8.68571 20.9998 12.2432 21C17.0561 20.9998 21 16.9938 21 12C21 7.00621 17.0561 3.00021 12.2432 3C9.38943 3.00015 6.84655 4.40307 5.24316 6.59082L5.23242 6.60547L5.22168 6.61914L3.84375 8.36621L3.05859 7.74609L2.27344 7.12695L3.65137 5.38086C5.60921 2.72718 8.72573 1.00015 12.2432 1Z"
      fill="currentColor"
    />
    <path d="M2.5 4V8H6.5" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `arrow-rotate-anticlockwise`. */
export const restartGlyph: Glyph = resetGlyph;

/** Nucleo Sharp's `robot`. */
export const robotGlyph: Glyph = (
  <>
    <path d="M12 15V20" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M6 20V15H18V20" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M12 4V1" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      d="M22 4L2 4L2 20L22 20L22 4Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <rect x="7" y="8" width="3" height="3" fill="currentColor" />
    <rect x="14" y="8" width="3" height="3" fill="currentColor" />
  </>
);

/** Nucleo Sharp's `gear`. */
export const settingsGlyph: Glyph = (
  <>
    <path
      d="M10.5 2H13.5L14.1693 3.3386C14.6144 4.22882 15.6464 4.65628 16.5906 4.34154L18.0104 3.86827L20.1317 5.98959L19.6585 7.40939C19.3437 8.35362 19.7712 9.38559 20.6614 9.8307L22 10.5V13.5L20.6614 14.1693C19.7712 14.6144 19.3437 15.6464 19.6585 16.5906L20.1317 18.0104L18.0104 20.1317L16.5906 19.6585C15.6464 19.3437 14.6144 19.7712 14.1693 20.6614L13.5 22H10.5L9.8307 20.6614C9.38559 19.7712 8.35362 19.3437 7.40939 19.6585L5.98959 20.1317L3.86827 18.0104L4.34154 16.5906C4.65628 15.6464 4.22882 14.6144 3.3386 14.1693L2 13.5V10.5L3.3386 9.8307C4.22882 9.38559 4.65628 8.35362 4.34154 7.40939L3.86827 5.98959L5.98959 3.86827L7.40939 4.34154C8.35361 4.65628 9.38559 4.22882 9.8307 3.3386L10.5 2Z"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    />
    <path
      d="M15 12C15 13.6569 13.6569 15 12 15C10.3431 15 9 13.6569 9 12C9 10.3431 10.3431 9 12 9C13.6569 9 15 10.3431 15 12Z"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `square-arrow-up`. */
export const shareGlyph: Glyph = (
  <>
    <path
      d="M3 3L3 21L21 21L21 3L3 3Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M12 17L12 7.00002L12 7.29564"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M16.2427 11.2426L12 6.99997L7.75739 11.2426"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `shield`. */
export const shieldGlyph: Glyph = (
  <path
    d="M20.3777 12.9014L21 4.5L20.4499 4.445C17.508 4.1508 14.6445 3.32223 12 2C9.35553 3.32223 6.49199 4.1508 3.55006 4.44499L3 4.5L3.62236 12.9014C3.85658 16.0632 5.73712 18.8685 8.57285 20.2864L12.0001 22L15.4272 20.2864C18.263 18.8685 20.1435 16.0632 20.3777 12.9014Z"
    stroke="currentColor"
    strokeWidth="2"
    strokeMiterlimit="10"
    strokeLinecap="square"
    fill="none"
  />
);

/** Nucleo Sharp's `sidebar-left-hide`. */
export const sidebarHideGlyph: Glyph = (
  <>
    <path
      d="M8 4L8 20"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M22 20L22 4L2 4L2 20L22 20Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M15.5 9L12.5 12L15.5 15"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `sidebar-left-show`. */
export const sidebarShowGlyph: Glyph = (
  <>
    <path
      d="M16 4L16 20"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M22 20L22 4L2 4L2 20L22 20Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M8.5 9L11.5 12L8.5 15"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `open-rect-arrow-out`. */
export const signOutGlyph: Glyph = (
  <>
    <path d="M15 12L2.5 12L3.5 12" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M10 2H20V22H10" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M7.5 7L2.5 12L7.5 17" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `arrow-up`. */
export const sortAscendingGlyph: Glyph = (
  <>
    <path
      d="M12 21V3.00003V3.50003"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M19 10L12 3L5 10"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `arrow-down`. */
export const sortDescendingGlyph: Glyph = (
  <>
    <path
      d="M12 2.99997V21V20.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M19 14L12 21L5 14"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `moon`. */
export const themeDarkGlyph: Glyph = (
  <path
    d="M3 11.9232C3 17.4885 7.5372 22 13.1341 22C16.9486 22 20.2708 19.9045 22 16.8081C21.4246 16.909 20.8325 16.9616 20.228 16.9616C14.6311 16.9616 10.0939 12.4501 10.0939 6.88486C10.0939 5.11247 10.5541 3.44695 11.3621 2C6.61007 2.83329 3 6.95906 3 11.9232Z"
    stroke="currentColor"
    strokeWidth="2"
    strokeMiterlimit="10"
    strokeLinecap="square"
    strokeLinejoin="bevel"
    fill="none"
  />
);

/** Nucleo Sharp's `brightness-increase`. */
export const themeLightGlyph: Glyph = (
  <>
    <path
      d="M12 17C14.7614 17 17 14.7614 17 12C17 9.23858 14.7614 7 12 7C9.23858 7 7 9.23858 7 12C7 14.7614 9.23858 17 12 17Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M12 1V3" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M12 21V23" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      d="M23.005 11.995L21.005 11.995"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M3.005 11.995L1.005 11.995"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M4.2233 4.22534L5.63751 5.63956"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M18.3654 18.3676L19.7796 19.7818"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M19.7796 4.21826L18.3654 5.63248"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path
      d="M5.63751 18.3605L4.2233 19.7747"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** Nucleo Sharp's `eye-slash`. */
export const unpublishGlyph: Glyph = hiddenGlyph;

/** Nucleo Sharp's `user`. */
export const userGlyph: Glyph = (
  <>
    <path
      d="M16 6C16 8.20914 14.2091 10 12 10C9.79086 10 8 8.20914 8 6C8 3.79086 9.79086 2 12 2C14.2091 2 16 3.79086 16 6Z"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    />
    <path
      d="M21 21.0001V16.3096C15.4029 13.2001 8.59712 13.2001 3 16.3096V21.0001H21Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
  </>
);

/** X's logo, Nucleo social-media's `x-twitter`, drawn in a 32 by 32 box and scaled to fit. */
export const xLogoGlyph: Glyph = (
  <g transform="scale(0.75)" fill="currentColor">
    <path d="M18.42,14.009L27.891,3h-2.244l-8.224,9.559L10.855,3H3.28l9.932,14.455L3.28,29h2.244l8.684-10.095,6.936,10.095h7.576l-10.301-14.991h0Zm-3.074,3.573l-1.006-1.439L6.333,4.69h3.447l6.462,9.243,1.006,1.439,8.4,12.015h-3.447l-6.854-9.804h0Z" />
  </g>
);
