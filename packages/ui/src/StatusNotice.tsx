import {NoticeFrame} from '#/NoticeFrame.tsx';
import type {NoticeContentProps} from '#/NoticeFrame.tsx';

/*
 * Types.
 */

export type StatusNoticeProps = NoticeContentProps;

/*
 * Components.
 */

/** Page news announced politely without taking focus. */
export function StatusNotice({children, actions}: StatusNoticeProps) {
  return (
    <NoticeFrame role="status" actions={actions}>
      {children}
    </NoticeFrame>
  );
}
