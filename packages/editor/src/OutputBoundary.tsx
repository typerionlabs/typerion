import {Component} from 'react';
import type {ReactNode} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * A cell's output that can't draw says why in the cell, and the rest of the page goes on. A control or a
 * figure the cell's run describes may hold a value the design system refuses, such as a time a clock
 * change skips.
 */
export class OutputBoundary extends Component<
  {
    readonly cellName: string;
    /** What the output draws from. A change, as a new run brings, draws it again. */
    readonly drawnFrom: readonly unknown[];
    readonly children: ReactNode;
  },
  {readonly error: Error | undefined; readonly drawnFrom: readonly unknown[]}
> {
  override state: {readonly error: Error | undefined; readonly drawnFrom: readonly unknown[]} = {
    error: undefined,
    drawnFrom: this.props.drawnFrom
  };

  static getDerivedStateFromError(error: unknown): Partial<OutputBoundary['state']> {
    return {error: error instanceof Error ? error : new Error(String(error))};
  }

  static getDerivedStateFromProps(
    props: OutputBoundary['props'],
    state: OutputBoundary['state']
  ): Partial<OutputBoundary['state']> | null {
    const isSame =
      props.drawnFrom.length === state.drawnFrom.length &&
      props.drawnFrom.every((part, index) => part === state.drawnFrom[index]);
    // React's own contract: `null` keeps the state as it is.
    return isSame ? null : {error: undefined, drawnFrom: props.drawnFrom};
  }

  override render(): ReactNode {
    const {error} = this.state;
    if (error === undefined) {
      return this.props.children;
    }
    return (
      <p className={outputError} role="alert">
        The output of cell {this.props.cellName} can’t be drawn: {error.message}
      </p>
    );
  }
}

/*
 * Styles.
 */

const outputError = css({
  padding: 'output.error',
  borderLeftWidth: 'tonedEdge',
  borderLeftStyle: 'solid',
  borderLeftColor: 'danger',
  color: 'danger',
  fontFamily: 'code',
  fontSize: 'log',
  whiteSpace: 'pre-wrap'
});
