import {NoticeFrame} from '#/NoticeFrame.tsx';
import type {NoticeContentProps} from '#/NoticeFrame.tsx';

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
