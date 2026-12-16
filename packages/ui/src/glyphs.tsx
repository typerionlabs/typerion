/*
 * Control glyphs are the inner markup of 24 by 24 drawings in `currentColor`. They come from Nucleo
 * Sharp, whose outlines suit the type, and from Nucleo core where a face must be filled.
 * Nucleo drawings © Nucleo (nucleoapp.com), used under the Nucleo license, not Apache 2.0. See NOTICE.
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

/** Nucleo Sharp's `arrow-up-right`, at the stroke of regular text when drawn at `size="text"`. */
export const externalLinkGlyph: Glyph = (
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

/** Nucleo Sharp's `message`. */
export const messageGlyph: Glyph = (
  <path
    d="M22 4H2V18H9L11.25 22H12.75L15 18H22V4Z"
    stroke="currentColor"
    strokeWidth="2"
    strokeMiterlimit="10"
    strokeLinecap="square"
    fill="none"
  />
);

/** Nucleo Sharp's `minus`. */
export const mixedGlyph: Glyph = (
  <path d="M3 12L21 12" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
);

/** Nucleo Sharp's `dots-vertical`. */
export const moreVerticalGlyph: Glyph = (
  <>
    <path d="M12 12H12.01" stroke="currentColor" strokeWidth="3" strokeLinecap="square" fill="none" />
    <path d="M12 5H12.01" stroke="currentColor" strokeWidth="3" strokeLinecap="square" fill="none" />
    <path d="M12 19H12.01" stroke="currentColor" strokeWidth="3" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `chevron-right-sm`. */
export const nextGlyph: Glyph = chevronRightGlyph;

/** Nucleo Sharp's `media-pause`. */
export const pauseGlyph: Glyph = (
  <>
    <path d="M4 4V20H9V4H4Z" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M15 4V20H20V4H15Z" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
  </>
);

/** Nucleo Sharp's `media-play`. */
export const playGlyph: Glyph = (
  <path d="M6 4V20L20 12L6 4Z" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
);

/** Nucleo Sharp's `chevron-left-sm`. */
export const previousGlyph: Glyph = (
  <path d="M13.5 16L9.5 12L13.5 8" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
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
