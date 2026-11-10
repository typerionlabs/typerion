import {css} from '#styled-system/css/index.js';

export function ReadHeading({title, summary}: {readonly title: string; readonly summary: string}) {
  return (
    <header className={heading}>
      <h1 className={titleLine}>{describeTitle(title)}</h1>
      {summary !== '' && <p className={summaryLine}>{summary}</p>}
    </header>
  );
}

/*
 * Styles.
 */

const heading = css({display: 'flex', flexDirection: 'column', gap: 'hero.gap'});
const titleLine = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});
const summaryLine = css({fontSize: 'notice', color: 'text.muted'});

/*
 * Helpers.
 */

function describeTitle(title: string): string {
  return title.trim() === '' ? 'Untitled' : title;
}
