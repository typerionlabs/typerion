import {defineConfig} from '@pandacss/dev';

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
    'html[data-sidebar-drawer]': {overflow: 'hidden'}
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
      // the PoC's phone bar did, and below `pageEndWide` for an end of four or more actions, as a
      // host's is. A failed save folds it sooner, below `pageEndFailed` and `pageEndFailedWide`, which
      // add the folded failure's room, `saveStatusShort` and a gap. CSS can't fold by the room the end
      // actually takes without a hidden copy of it, so these are fixed. They measure the bar inside its
      // padding, as its container query does.
      //
      // The save status measures its own room. `saveStatusRoom` holds the room past its words, the
      // whole failure or a settled status's word, and `saveStatusTimeRoom` the room past its edited
      // time. Each is `saveStatusSlack` while what it measures fits, and below `saveStatusFits`, inside
      // that slack, what it measures no longer fits: the time goes first, then the settled status, and
      // a failure folds to its short form, whatever the refusal says and however many controls follow.
      containerNames: ['cellHeader', 'saveStatusRoom', 'saveStatusTimeRoom'],
      containers: {
        exports: '19.5rem',
        fullLabels: '34rem',
        pageEnd: '33rem',
        // Wide hosts may spell out Share and Copy link instead of showing only their glyphs.
        pageEndWide: '48rem',
        pageEndFailed: '39rem',
        pageEndFailedWide: '54rem',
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
        containerNames: {
          article: {value: 'article'},
          pageBar: {value: 'pageBar'},
          cellHeader: {value: 'cellHeader'},
          saveStatusRoom: {value: 'saveStatusRoom'},
          saveStatusTimeRoom: {value: 'saveStatusTimeRoom'}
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
            center: {value: '{spacing.pct50}'},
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
            // Between a header's name and its column's options, the PoC's 0.15rem to the nearest step.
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
          code: {value: '{spacing.3}'},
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
          dataGrid: {
            compactRowHeader: {value: '{sizes.9}'},
            addColumn: {value: '{sizes.9}'},
            compactAddColumn: {value: '{sizes.8}'},
            status: {value: '{sizes.em140}'}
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
          // About seven letters of a draft's title in the page bar, which it keeps, ending in an ellipsis,
          // before its save status folds, so a reader still knows which notebook the bar is about. Once
          // the status has folded and the bar is narrower still, it keeps `folded`: a letter and its
          // ellipsis.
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
          libraryIndex: {heading: {value: '{fontSizes.1}'}},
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
