import {NoticeFrame} from '#/Notice.tsx';
import type {NoticeContentProps} from '#/Notice.tsx';

/*
 * Types.
 */

export type AlertNoticeProps = NoticeContentProps;

/*
 * Components.
 */

/** An urgent page message announced immediately without taking focus. */
export function AlertNotice({children, actions}: AlertNoticeProps) {
  return (
    <NoticeFrame role="alert" actions={actions}>
      {children}
    </NoticeFrame>
  );
}
