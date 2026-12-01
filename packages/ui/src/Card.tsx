import {useId} from 'react';
import type {ReactNode} from 'react';
import {Link as AriaLink} from 'react-aria-components';

import {card} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type CardProps = {
  href: string;
  title: string;
  /** Drawn only when it has words, so an empty one leaves no gap. */
  description?: string;
  /** The image `ui` frames at the preview's shape. Its card's title names it, so it is decorative. */
  preview?: ReactNode;
};

/*
 * Components.
 */

/**
 * One item of a `CardGrid`, and only ever its child, since it is the grid's list item. Its title is its
 * link, which reaches over the whole card, so a list of links reads one name each and the description
 * describes it. It is a real link in the server's markup, so a press before the page's code loads still
 * opens it.
 */
export function Card({href, title, description, preview}: CardProps) {
  const descriptionId = useId();
  const hasDescription = description !== undefined && description !== '';
  const styles = card();
  return (
    <CardFrame title={title} description={description} hasPreview={preview !== undefined}>
      {preview !== undefined && <span className={styles.preview}>{preview}</span>}
      <span className={styles.text}>
        <AriaLink
          href={href}
          className={styles.title}
          aria-describedby={hasDescription ? descriptionId : undefined}
        >
          {title}
        </AriaLink>
        {hasDescription && (
          <span id={descriptionId} className={styles.description}>
            {description}
          </span>
        )}
      </span>
    </CardFrame>
  );
}

/** Reserves the same text and preview geometry before a card's children arrive. */
export function CardFrame({
  title,
  description,
  hasPreview,
  children
}: Pick<CardProps, 'title' | 'description'> & {hasPreview: boolean; children?: ReactNode}) {
  return (
    <li
      className={card().root}
      data-has-preview={hasPreview ? '' : undefined}
      data-title={title}
      data-description={description !== undefined && description !== '' ? description : undefined}
    >
      {children}
    </li>
  );
}
