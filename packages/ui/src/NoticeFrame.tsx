import type {ReactNode} from 'react';

import {notice} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type NoticeContentProps = {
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
export function NoticeFrame({role, children, actions}: NoticeContentProps & {role: 'status' | 'alert'}) {
  const styles = notice();
  return (
    <div className={styles.root} role={role}>
      <div className={styles.text}>{children}</div>
      {actions !== undefined && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}
