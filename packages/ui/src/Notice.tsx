import type {ReactNode} from 'react';

import {notice} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type NoticeProps = {
  /** `alert` for something that needs a choice or went wrong, `status` for news that needs none. */
  role: 'status' | 'alert';
  /** One or more paragraphs. */
  children: ReactNode;
  /** Buttons, on the text's line when there is room and under it when not. */
  actions?: ReactNode;
};

/*
 * Components.
 */

/**
 * Something a person should know about the page they are on, in its flow rather than over it, so it never
 * takes the focus from what they are doing.
 */
export function Notice({role, children, actions}: NoticeProps) {
  const styles = notice();
  return (
    <div className={styles.root} role={role}>
      <div className={styles.text}>{children}</div>
      {actions !== undefined && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}
