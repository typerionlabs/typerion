/*
 * These drawings stay behind deferred surfaces rather than sharing native controls' first load.
 * Nucleo drawings © Nucleo (nucleoapp.com), used under the Nucleo license, not Apache 2.0. See NOTICE.
 */

import type {Glyph} from '#/Icon.tsx';

/*
 * Constants.
 */

/** Nucleo Sharp's `keyboard-4`. */
export const keyboardGlyph: Glyph = (
  <>
    <path d="M22 6H2V18H22V6Z" stroke="currentColor" strokeWidth="2" fill="none" />
    <path d="M14 14H10" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M6 10H6.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M6 14H6.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M10 10H10.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M14 10H14.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M18 10H18.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M18 14H18.01" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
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

/** Nucleo core's `cloud-2`, paired with `cloud-slash`. */
export const cloudGlyph: Glyph = (
  <path
    d="m19,19c2.2,0,4-1.8,4-4s-1.8-4-4-4h0c-.3-3.9-3.5-7-7.5-7s-7.3,3.2-7.5,7.1c-1.7.4-3,2-3,3.9,0,2.2,1.8,4,4,4h14Z"
    transform="translate(0 .5)"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="square"
    strokeMiterlimit="10"
    fill="none"
  />
);

/** Nucleo core's `cloud-slash`. */
export const cloudOffGlyph: Glyph = (
  <>
    <path
      d="m10.657,19h8.343c2.209,0,4-1.791,4-4s-1.791-4-4-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="square"
      strokeMiterlimit="10"
      strokeWidth="2"
    />
    <path
      d="m17.276,6.724c-1.373-1.664-3.449-2.724-5.776-2.724-4.019,0-7.29,3.164-7.482,7.136-1.732.44-3.018,1.996-3.018,3.864,0,2.209,1.791,4,4,4"
      fill="none"
      stroke="currentColor"
      strokeMiterlimit="10"
      strokeWidth="2"
    />
    <line
      x1="22"
      y1="2"
      x2="2"
      y2="22"
      fill="none"
      stroke="currentColor"
      strokeLinecap="square"
      strokeMiterlimit="10"
      strokeWidth="2"
    />
  </>
);

/** Nucleo core's `window`. */
export const windowGlyph: Glyph = (
  <>
    <line
      x1="2"
      y1="10"
      x2="22"
      y2="10"
      fill="none"
      stroke="currentColor"
      strokeMiterlimit="10"
      strokeWidth="2"
    />
    <rect
      x="2"
      y="4"
      width="20"
      height="16"
      rx="2"
      ry="2"
      fill="none"
      stroke="currentColor"
      strokeLinecap="square"
      strokeMiterlimit="10"
      strokeWidth="2"
    />
    <circle cx="5" cy="7" r="1" fill="currentColor" strokeWidth="0" />
    <circle cx="8" cy="7" r="1" fill="currentColor" strokeWidth="0" />
  </>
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

/** Nucleo Sharp's `export`. */
export const exportGlyph: Glyph = (
  <>
    <path d="M12 15L12 2V3" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M8 6L12 2L16 6" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M7.75879 10H4V20H20V10H16.2363L18.2363 8H22V22H2V8H5.75879L7.75879 10Z" fill="currentColor" />
  </>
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

/** Nucleo core's `folder`. */
export const folderGlyph: Glyph = (
  <path
    d="M2 5V18C2 19.1046 2.89543 20 4 20H20C21.1046 20 22 19.1046 22 18V8C22 6.89543 21.1046 6 20 6H13L10 3H4C2.89543 3 2 3.89543 2 5Z"
    stroke="currentColor"
    strokeWidth="2"
    strokeMiterlimit="10"
    strokeLinecap="square"
    fill="none"
  />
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

/** Nucleo Sharp's `gauge`. */
export const gaugeGlyph: Glyph = (
  <>
    <path
      d="M12 3C6.47715 3 2 7.47715 2 13C2 16.2712 3.57069 19.1755 5.99903 21H18.001C20.4293 19.1755 22 16.2712 22 13C22 7.47715 17.5228 3 12 3Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeMiterlimit="10"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M12 13L8 9" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      d="M12 6C15.8658 6.0002 19 9.13413 19 13C19 14.7921 18.3255 16.4292 17.2178 17.667L15.7275 16.333C16.5197 15.4478 17 14.2811 17 13C17 10.2387 14.7613 8.0002 12 8C11.7598 8.00002 11.5237 8.01817 11.293 8.05078L9.64941 6.40625C10.3851 6.14401 11.1767 6.00004 12 6Z"
      fill="currentColor"
    />
    <path
      d="M7.04883 12.3057C7.01741 12.5323 7.00002 12.7642 7 13C7.00009 14.2809 7.48046 15.4479 8.27246 16.333L6.78223 17.667C5.67467 16.4294 5.00009 14.7919 5 13C5.00004 12.1804 5.14239 11.392 5.40234 10.6592L7.04883 12.3057Z"
      fill="currentColor"
    />
  </>
);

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

/** Nucleo Sharp's `rect-login`. */
export const signInGlyph: Glyph = (
  <>
    <path d="M3 12H14.5H14" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      d="M10.5 16L14.5 12L10.5 8"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      fill="none"
    />
    <path d="M5 17V22H19V2H5V7" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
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

/** Nucleo Sharp's `user-plus`. */
export const userAddGlyph: Glyph = (
  <>
    <path
      d="M16 6C16 8.20914 14.2091 10 12 10C9.79086 10 8 8.20914 8 6C8 3.79086 9.79086 2 12 2C14.2091 2 16 3.79086 16 6Z"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    />
    <path d="M14 18H22" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path d="M18 14V22" stroke="currentColor" strokeWidth="2" strokeLinecap="square" fill="none" />
    <path
      d="M11 15.0059C8.59169 15.1433 6.20555 15.7779 4 16.9092V20H11V22H2V15.7217L2.51465 15.4355C5.16314 13.9642 8.06861 13.1551 11 13.0049V15.0059Z"
      fill="currentColor"
    />
  </>
);
