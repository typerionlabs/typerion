import {createFileRoute, redirect} from '@tanstack/react-router';

/*
 * Components.
 */

/** A library notebook is read, and edited as a copy, so its old editor address opens its article. */
export const Route = createFileRoute('/_shell/$workspace/$name/edit')({
  beforeLoad: ({params}) => {
    throw redirect({to: '/$workspace/$name', params, statusCode: 308});
  }
});
