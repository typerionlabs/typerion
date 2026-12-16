import {defineConfig} from '@pandacss/dev';
import {INLINE_CODE_STYLE} from '@typerionlabs/ui/inline-code';

/*
 * Config.
 */

export default defineConfig({
  designSystem: '@typerionlabs/ui',
  include: ['src/**/*.{ts,tsx}'],
  // Tests render components to check their behavior. What they render is never the app's.
  exclude: ['src/**/*.test.{ts,tsx}'],
  outdir: 'styled-system',
  globalCss: {
    'html[data-sidebar-drawer]': {overflow: 'hidden'},
    'html[data-sidebar="open"]:has(#notebooks-sidebar):not(:has([hidden] #notebooks-sidebar, [style*="display: none"] #notebooks-sidebar))':
      {
        sidebar: {'--main-area-start': 'var(--sidebar-width, token(sizes.sidebar))'}
      },
    // Static prose styles stay in CSS rather than every reader's JavaScript class list.
    '[data-text-prose]': {
      color: 'text',
      fontFamily: 'body',
      lineHeight: 'body',
      overflowWrap: 'anywhere',
      minWidth: 'none',
      maxWidth: 'readableColumn',
      '& :where(p, ul, ol, pre, blockquote, table, hr, .diagram)': {marginBlock: 'output'},
      '& > :first-child, & :is(blockquote, li) > :first-child': {marginBlockStart: 'none'},
      '& > :last-child, & :is(blockquote, li) > :last-child': {marginBlockEnd: 'none'},
      '& p': {textWrap: 'pretty'},
      '& :is(h1, h2, h3, h4, h5, h6)': {
        fontFamily: 'heading',
        fontWeight: 'heading',
        lineHeight: 'tip',
        textWrap: 'balance',
        marginBlockStart: 'reader.headingBefore',
        marginBlockEnd: 'reader.headingAfter',
        scrollMarginTop: '{sizes.cellScrollClearance}'
      },
      '& h1': {fontSize: 'prose.h1', narrowDown: {fontSize: 'prose.h1.narrow'}},
      '& h2': {fontSize: 'prose.h2', narrowDown: {fontSize: 'prose.h2.narrow'}},
      '& h3': {fontSize: 'prose.h3', narrowDown: {fontSize: 'prose.h3.narrow'}},
      '& h4': {fontSize: 'prose.h4', narrowDown: {fontSize: 'prose.h4.narrow'}},
      '& h5': {fontSize: 'prose.h5', narrowDown: {fontSize: 'prose.h5.narrow'}},
      '& h6': {fontSize: 'prose.h6', narrowDown: {fontSize: 'prose.h6.narrow'}},
      '& strong, & th': {fontWeight: 'sectionHeading'},
      '& em': {fontStyle: 'italic'},
      '& :where(s)': {textDecoration: 'line-through'},
      '& :where(ul, ol)': {paddingInlineStart: 'reader.headingBefore', listStylePosition: 'outside'},
      '& :where(ul)': {listStyleType: 'disc'},
      '& ol': {listStyleType: 'decimal'},
      '& ul ul': {listStyleType: 'circle'},
      '& ul ul ul': {listStyleType: 'square'},
      '& li + li': {marginBlockStart: 'reader.partGap'},
      '& li > :is(ul, ol)': {marginBlock: 'reader.partGap'},
      '& li.task-list-item': {listStyleType: 'none'},
      '& .task-list-label': {position: 'relative', cursor: 'default'},
      '& .task-list-label > input': {srOnly: true},
      // Prepared prose shares the checkbox tokens without adding a reader-side control module.
      '& .task-list-box': {
        position: 'absolute',
        display: 'grid',
        placeItems: 'center',
        width: 'checkbox.box',
        height: 'checkbox.box',
        borderWidth: 'checkbox',
        borderStyle: 'solid',
        borderColor: 'toggle.edge',
        borderRadius: 'checkbox',
        forcedColorAdjust: 'none',
        opacity: 'disabled',
        _moreContrast: {borderColor: 'text'},
        _highContrast: {borderColor: 'text.disabled'},
        insetInlineStart: 'calc(-1 * ({sizes.checkbox.box} + {spacing.choice.gap}))',
        insetBlockStart: 'calc(({sizes.lh100} - {sizes.checkbox.box}) / 2)',
        pointerEvents: 'none'
      },
      '& .task-list-label[data-selected] > .task-list-box': {
        backgroundColor: 'accent',
        borderColor: 'accent',
        _highContrast: {backgroundColor: 'text.disabled', borderColor: 'text.disabled'}
      },
      '& .task-list-mark': {visibility: 'hidden'},
      '& .task-list-label[data-selected] .task-list-mark': {visibility: 'visible'},
      '& hr': {borderTopColor: 'border', borderTopWidth: 'control', borderTopStyle: 'solid'},
      // Markdown's links are plain anchors with no React Aria hover state, so they take the native one.
      '& a': {
        color: 'accent',
        textDecoration: 'underline',
        textUnderlineOffset: 'underlineOffset',
        _nativeHover: {textDecorationThickness: '{borderWidths.underline}'}
      },
      '& :is(.citation, .note-reference, ol.notes > li)': {scrollMarginTop: '{sizes.cellScrollClearance}'},
      '& :is(a, pre, table, [data-heading]):focus-visible': {
        outlineColor: 'focusRing',
        outlineStyle: 'solid',
        outlineWidth: 'focusRing',
        outlineOffset: 'focusRing.offset'
      },
      '& code, & pre': {fontFamily: 'code', color: 'code.text', background: 'code.bg'},
      '& :not(pre) > code': INLINE_CODE_STYLE,
      '& :is(pre, table, img)': {maxWidth: 'fill'},
      '& pre': {padding: 'control.inline', overflowX: 'auto', whiteSpace: 'pre'},
      '& blockquote': {
        borderInlineStartWidth: 'control',
        borderInlineStartStyle: 'solid',
        borderColor: 'border',
        paddingInlineStart: 'control.inline'
      },
      // Deeper quotes must leave a phone's remaining text column readable.
      '& blockquote blockquote blockquote blockquote': {
        paddingInlineStart: 'none',
        borderInlineStartWidth: 'none'
      },
      '& table': {display: 'block', overflowX: 'auto', overflowWrap: 'normal', borderCollapse: 'collapse'},
      '& th, & td': {
        padding: 'field.block',
        borderWidth: 'control',
        borderStyle: 'solid',
        borderColor: 'border'
      },
      '& data.live-value': {fontVariantNumeric: 'tabular-nums', whiteSpace: 'pre-wrap'},
      '& :where([data-pending=true])': {color: 'text.muted'},
      '& .formula[data-stale=true], & .diagram[data-state=stale]': {opacity: 'busy'},
      '& .math-error, & .math-problem, & .text-problem': {color: 'danger'},
      '& .diagram-problem': {color: 'text.muted'},
      '& .diagram': {overflowX: 'auto', maxWidth: 'fill'},
      '& img': {height: 'auto'},
      '& ol.notes': {color: 'text.muted', paddingInlineStart: 'control.inline'},
      '& .katex-display': {overflowX: 'auto', overflowY: 'hidden'},
      // A single math box cannot break across lines.
      '& :is(p, li):has(.katex)': {overflowX: 'auto', overflowY: 'hidden'},
      // An outside marker would be clipped by the formula's scroll box.
      '& li:has(.katex)': {listStylePosition: 'inside'},
      '& li:has(.katex) > p:first-child': {display: 'inline'},
      // Keep the task box inside math's scroll clip without moving the text edge.
      '& li.task-list-item:has(.katex)': {
        marginInlineStart: 'calc(-1 * ({sizes.checkbox.box} + {spacing.choice.gap}))',
        paddingInlineStart: 'calc({sizes.checkbox.box} + {spacing.choice.gap})'
      },
      _highContrast: {'& .diagram': {borderWidth: 'control', borderStyle: 'solid', borderColor: 'text'}}
    }
  },
  theme: {
    extend: {
      // Below `exports`, a cell's header has no room for its name at its least, the exports badge, its
      // longest worded status and Run together, so beside a word the badge leaves for the cell's menu.
      // A timing clips to its number instead. Measured in Chromium: beside "Not run" the header
      // overflows below 284 px, and "Running…", the longest short word, is 26 px wider. Below
      // `fullLabels`, the longest full status wouldn't fit
      // beside the badge's full label, so both show their short forms. Both measure the header's content
      // box.
      //
      // A page bar's end, its mode switch, actions and theme, folds into its ⋮ below `pageEnd`, as
      // a phone bar does, and below `pageEndWide` for an end of four or more actions, as a
      // host's is. A failed save folds it sooner, below `pageEndFailed` and `pageEndFailedWide`, which
      // add the folded failure's room, `saveStatusShort` and a gap. CSS can't fold by the room the end
      // actually takes without a hidden copy of it, so these are fixed. They measure the bar inside its
      // padding, as its container query does.
      //
      // Settled saves leave the title's row entirely below `pageStatus`. Failures instead measure the
      // room past their sentence and fold below `saveStatusFits`.
      containerNames: ['cellHeader', 'saveStatusRoom', 'pageName'],
      containers: {
        exports: '19.5rem',
        fullLabels: '34rem',
        pageEnd: '33rem',
        // Wide hosts may spell out Share and Copy link instead of showing only their glyphs.
        pageEndWide: '48rem',
        pageEndFailed: '39rem',
        pageEndFailedWide: '54rem',
        // Leaves a readable title beside a whole settled status, after the bar's controls take their room.
        pageStatus: '24rem',
        saveStatusFits: '0.0625rem'
      },
      // The editor's roles, each named for what it styles and drawn from the design system's scale.
      // `none`, `fill`, `codeSelection`, `cardBody` and the `article` container name restate ui's tokens
      // under a reference, since the Panda lint takes a token valued `0`, `100%`, a mix or a `calc` as
      // primitive.
      tokens: {
        sizes: {
          heroLineBox: {
            value: 'calc({sizes.lh100} + 2 * {spacing.hero.block} + 2 * {borderWidths.control})'
          }
        },
        spacing: {
          codeAndStatus: {value: 'calc({spacing.3} + {fontSizes.status} * {lineHeights.body})'}
        },
        containerNames: {
          article: {value: 'article'},
          pageBar: {value: 'pageBar'},
          pageName: {value: 'pageName'},
          cellHeader: {value: 'cellHeader'},
          saveStatusRoom: {value: 'saveStatusRoom'}
        }
      },
      semanticTokens: {
        colors: {codeSelection: {value: '{colors.selection}'}, picked: {value: '{colors.selection}'}},
        spacing: {
          none: {value: '{spacing.0}'},
          dataGrid: {
            gap: {value: '{spacing.2}'},
            padding: {value: '{spacing.3}'},
            cell: {value: '{spacing.2.4}'},
            toolbar: {value: '{spacing.2.4}'},
            compact: {value: '{spacing.0.8}'},
            focusRing: {value: '{spacing.focusRing.inside}'},
            detail: {value: '{spacing.1.6}'}
          },
          floating: {
            center: {value: '{spacing.floating.mainCenter}'},
            edge: {value: '{spacing.3}'},
            window: {value: '{spacing.6}'},
            block: {value: '{spacing.1.4}'},
            modeBlock: {value: '{spacing.1.2}'}
          },
          sidebar: {
            DEFAULT: {value: '{spacing.3}'},
            gap: {value: '{spacing.3}'},
            rowGap: {value: '{spacing.0.5}'},
            rowEnd: {value: '{spacing.1}'},
            focusRing: {value: '{spacing.focusRing.inside}'}
          },
          notebook: {DEFAULT: {value: '{spacing.4}'}, cells: {value: '{spacing.6}'}},
          reader: {
            partGap: {value: '{spacing.1}'},
            headingBefore: {value: '{spacing.6}'},
            headingAfter: {value: '{spacing.2}'}
          },
          table: {
            gap: {value: '{spacing.1.6}'},
            block: {value: '{spacing.1.2}'},
            inline: {value: '{spacing.3}'},
            mark: {value: '{spacing.1}'},
            // Between a header's name and its column's options, 0.15rem rounded to the nearest step.
            options: {value: '{spacing.0.5}'}
          },
          legend: {
            column: {value: '{spacing.4}'},
            row: {value: '{spacing.1}'},
            swatch: {value: '{spacing.1.5}'}
          },
          cell: {
            block: {value: '{spacing.2}'},
            inline: {value: '{spacing.3}'},
            gap: {DEFAULT: {value: '{spacing.3}'}, narrow: {value: '{spacing.2}'}},
            // Trimmed words keep room for ascenders and descenders inside a clipping line.
            wordRoom: {value: '{spacing.em50}'},
            // Draws the language badge and the name as one label, closer than the header's other parts.
            badgeOverlap: {value: '{spacing.1}'}
          },
          badge: {block: {value: '{spacing.0.6}'}, inline: {value: '{spacing.1.2}'}},
          code: {
            DEFAULT: {value: '{spacing.3}'},
            // Below the last line, the code's own padding and then the editor's status line, which
            // overlays it so a Vim mode or hint never covers code.
            end: {value: '{spacing.codeAndStatus}'}
          },
          problems: {
            block: {value: '{spacing.2}'},
            gap: {value: '{spacing.1.5}'},
            column: {value: '{spacing.2}'},
            // Stacked buttons stand a finger's reach apart on a touch screen, so no tap lands on the
            // wrong one: the touch target less a small control's height, 44 px less 28.
            coarseRow: {value: '{spacing.4}'}
          },
          output: {
            DEFAULT: {value: '{spacing.3}'},
            gap: {value: '{spacing.2}'},
            section: {value: '{spacing.3}'},
            label: {value: '{spacing.1}'},
            error: {value: '{spacing.2}'}
          },
          log: {value: '{spacing.0.5}'},
          nameField: {inline: {value: '{spacing.1}'}},
          saveStatus: {value: '{spacing.1}'},
          // Past the far edge of what it's set against, as a note hangs under its field.
          below: {value: '{sizes.pct100}'},
          addCell: {gap: {value: '{spacing.2}'}},
          // A front-page section's heading, then its cards.
          libraryIndex: {gap: {value: '{spacing.3}'}},
          // The front page's New notebook, Open… and drop hint, under its lede.
          openRow: {
            top: {value: '{spacing.4}'},
            row: {value: '{spacing.2}'},
            column: {value: '{spacing.3}'}
          },
          hero: {
            gap: {value: '{spacing.2}'},
            inline: {value: '{spacing.1}'},
            block: {value: '{spacing.0.4}'}
          },
          // The editor's tooltips: docs, their buttons, the rename field and the references list.
          tip: {
            block: {value: '{spacing.1.6}'},
            inline: {value: '{spacing.2.4}'},
            gap: {value: '{spacing.1.2}'},
            popup: {value: '{spacing.2}'},
            actions: {value: '{spacing.2}'},
            button: {value: '{spacing.1.2}'},
            field: {block: {value: '{spacing.0.8}'}, inline: {value: '{spacing.1.6}'}},
            list: {value: '{spacing.0.6}'},
            entry: {DEFAULT: {value: '{spacing.0.4}'}, inline: {value: '{spacing.2}'}}
          }
        },
        sizes: {
          none: {value: '{sizes.0}'},
          // Panda treats a calculated token as primitive, so the cell's role refers to ui's clearance.
          cellScrollClearance: {value: '{sizes.pageBarClearance}'},
          cellHeaderCap: {value: '{sizes.cap62}'},
          cellHeaderLine: {value: '{sizes.lh100}'},
          codeLine: {value: '{sizes.lh100}'},
          // A late font changes `ch`, so the opening and loaded description share a font-independent cap.
          lede: {value: '{sizes.readableColumn}'},
          heroLine: {value: '{sizes.heroLineBox}'},
          contentFit: {value: '{sizes.fitContent}'},
          contentMax: {value: '{sizes.maxContent}'},
          historyLine: {value: '{sizes.lh100}'},
          dataGrid: {
            compactRowHeader: {value: '{sizes.9}'},
            addColumn: {value: '{sizes.9}'},
            compactAddColumn: {value: '{sizes.8}'},
            // One line of the status's own text, so a line with nothing to say yet holds its place.
            status: {value: '{sizes.lh100}'}
          },
          // A legend's swatch is a short thick stroke, the shape a drawn line has in the picture.
          legendSwatch: {value: '{sizes.4.5}'},
          // A sort's arrow and its rank among several columns.
          sortMark: {value: '{sizes.5}'},
          // The editor's tooltips, wide enough for a signature. A symbol's docs scroll past their
          // height, and the references list past its own.
          languageDocs: {width: {value: '{sizes.96}'}, height: {value: '{sizes.75}'}},
          referenceList: {value: '{sizes.64}'},
          renameField: {value: '{sizes.58}'},
          // An add-cell button, wide enough for the longest kind, TypeScript, so the six read as one set. On
          // a phone it narrows so two share a line even on a folded phone's 280 px.
          addCell: {choice: {DEFAULT: {value: '{sizes.30}'}, narrow: {value: '{sizes.28}'}}},
          // The space between two cells, which holds the + that adds one there.
          cellGap: {DEFAULT: {value: '{sizes.11}'}, coarse: {value: '{sizes.12}'}},
          tipButton: {value: '{sizes.8}'},
          referenceEntry: {value: '{sizes.11}'},
          // A cell's name in the references list's closing line on a coarse pointer: WCAG 2.5.8's 24px,
          // since a name in a sentence is text, not a control that takes a full touch target.
          referenceName: {value: '{sizes.6}'},
          renameRefusal: {value: '{sizes.64}'},
          // About six letters of a cell's name, which it keeps before its status gives way.
          cellNameMin: {value: '{sizes.12}'},
          // About seven letters before a failure folds. `folded` keeps a letter and its ellipsis beside
          // the failure's short form on the narrowest bars.
          titleMin: {DEFAULT: {value: '{sizes.16}'}, folded: {value: '{sizes.8}'}},
          // A folded failure's room, "Not saved" and its ⓘ, which the title leaves it on the narrowest bar.
          saveStatusShort: {value: '{sizes.22}'},
          // Past a failure's sentence, so a sentence that fits leaves room, and the title's last share of
          // a shortfall, less than a layout unit, never folds it.
          saveStatusSlack: {value: '{spacing.px2}'},
          // One line of a view's readout or caption, held before its words arrive so nothing moves when
          // they do.
          readout: {line: {value: '{sizes.lh100}'}},
          // One line of a cell's status, which a part that doesn't fit wraps out of, whole.
          statusLine: {value: '{sizes.lh100}'}
        },
        fontSizes: {
          prose: {
            h1: {DEFAULT: {value: '{fontSizes.1.4}'}, narrow: {value: '{fontSizes.1.15}'}},
            h2: {DEFAULT: {value: '{fontSizes.1.25}'}, narrow: {value: '{fontSizes.1.1}'}},
            h3: {DEFAULT: {value: '{fontSizes.1.2}'}, narrow: {value: '{fontSizes.1.05}'}},
            h4: {DEFAULT: {value: '{fontSizes.1.15}'}, narrow: {value: '{fontSizes.1}'}},
            h5: {DEFAULT: {value: '{fontSizes.1.1}'}, narrow: {value: '{fontSizes.0.95}'}},
            h6: {DEFAULT: {value: '{fontSizes.1.05}'}, narrow: {value: '{fontSizes.0.9}'}}
          },
          code: {value: '{fontSizes.0.85}'},
          badge: {value: '{fontSizes.0.7}'},
          status: {value: '{fontSizes.0.8}'},
          log: {value: '{fontSizes.0.8}'},
          note: {value: '{fontSizes.0.9}'},
          legend: {value: '{fontSizes.0.875}'},
          caption: {value: '{fontSizes.0.75}'},
          title: {DEFAULT: {value: '{fontSizes.1.5}'}, narrow: {value: '{fontSizes.1.2}'}},
          lede: {value: '{fontSizes.1}'},
          libraryIndex: {
            heading: {
              DEFAULT: {value: '{fontSizes.prose.h2}'},
              narrow: {value: '{fontSizes.prose.h2.narrow}'}
            }
          },
          dataGrid: {
            DEFAULT: {value: '{fontSizes.0.8}'},
            note: {value: '{fontSizes.0.85}'},
            type: {value: '{fontSizes.0.68}'},
            rowNumber: {value: '{fontSizes.0.7}'},
            addAction: {value: '{fontSizes.1}'}
          }
        },
        fontWeights: {
          badge: {value: '{fontWeights.semibold}'},
          title: {value: '{fontWeights.regular}'},
          name: {value: '{fontWeights.regular}'},
          current: {value: '{fontWeights.semibold}'},
          dataGridHeader: {value: '{fontWeights.semibold}'},
          dataGridType: {value: '{fontWeights.regular}'},
          settingHeading: {value: '{fontWeights.semibold}'}
        },
        lineHeights: {
          badge: {value: '{lineHeights.1.4}'},
          docs: {value: '{lineHeights.1.5}'},
          legend: {value: '{lineHeights.1.25}'},
          libraryIndex: {heading: {value: '{lineHeights.1.25}'}}
        },
        radii: {
          none: {value: '{borderWidths.0}'},
          dataGridAction: {value: '{radii.4}'},
          cardBody: {value: '{radii.card.inner}'},
          badge: {value: '{radii.4}'},
          tipButton: {value: '{radii.4}'},
          mark: {value: '{radii.2}'}
        },
        borderWidths: {
          none: {value: '{borderWidths.0}'},
          connector: {value: '{borderWidths.2}'}
        }
      }
    }
  }
});
