import {includeConditionalArg} from 'storybook/internal/csf';
import type {ArgTypes, Parameters, StrictArgTypes} from 'storybook/internal/types';
import {inferControls} from 'storybook/preview-api';

/*
 * Types.
 */

export type ControlFlip = {name: string; value: unknown; reason: string | undefined};
type ControlPolicy = {
  disable?: boolean;
  include?: readonly string[];
  untested?: Record<string, string>;
};

/*
 * Constants.
 */

/** Placement controls need room to expose alignment instead of the viewport clamping both choices. */
export const CONTROL_VIEWPORT = {width: 1365, height: 768};

/*
 * Helpers.
 */

/** Resolves the same control inference and visibility rules as the preview's controls panel. */
export function findControlFlips(story: {
  args: Record<string, unknown>;
  argTypes: ArgTypes;
  parameters: Parameters;
}): ControlFlip[] {
  const policy = story.parameters.controls as ControlPolicy | undefined;
  if (policy?.disable === true) {
    return [];
  }
  if (!Array.isArray(policy?.include)) {
    throw new Error(
      'Set meta parameters.controls.include to the useful args, or disable controls for a fixed example.'
    );
  }
  const argTypes = inferControls({
    argTypes: story.argTypes as StrictArgTypes,
    parameters: {...story.parameters, __isArgsStory: true}
  });
  return policy.include.flatMap(name => {
    const argType = argTypes[name];
    if (!checkIsControlVisible(name, argType, story.args)) {
      return [];
    }
    assertUsefulControl(name, story.args[name]);
    const reason = policy.untested?.[name];
    assertOptOutReason(name, reason);
    const value = Array.isArray(argType.options)
      ? argType.options.find(option => !Object.is(option, story.args[name]))
      : chooseAlternate(name, argType, story.args[name]);
    return [{name, value, reason}];
  });
}

/**
 * @sideEffect Flips and restores each shown arg, checking the mounted story and its portals.
 */
export async function checkControlFlips(
  storyId: string,
  flips: readonly ControlFlip[],
  root: Element,
  rerender: (args: Record<string, unknown>) => Promise<void>
): Promise<void> {
  for (const {name, value, reason} of flips) {
    if (reason !== undefined) {
      console.info(`${storyId} control "${name}" not flipped: ${reason}`);
      continue;
    }
    const before = readControlSnapshot(root);
    try {
      await rerender({[name]: value});
      if (readControlSnapshot(root) === before) {
        throw new Error('Rendered output did not change.');
      }
    } catch (error) {
      throw new Error(
        `${storyId} control "${name}" fails. Pass the arg through render, or hide it with controls.include or argTypes.${name}.table.disable.`,
        {cause: error}
      );
    } finally {
      await rerender({});
    }
  }
}

function checkIsControlVisible(
  name: string,
  argType: StrictArgTypes[string] | undefined,
  args: Record<string, unknown>
): boolean {
  if (argType?.table?.disable === true || argType?.control === false) {
    return false;
  }
  if (!argType?.control) {
    throw new Error(
      `Control "${name}" needs an explicit argTypes control type when its initial arg is absent.`
    );
  }
  return includeConditionalArg(argType, args, {});
}

function assertUsefulControl(name: string, value: unknown): void {
  const isJsx = name === 'children' && typeof value !== 'string';
  if (/^on[A-Z]|^ref$|Ref$|^className$|^class$/.test(name) || isJsx) {
    throw new Error(
      `Hide control "${name}" with controls.include or argTypes.${name}.table.disable. Handlers, refs, class names and JSX children are not controls.`
    );
  }
}

function assertOptOutReason(name: string, reason: string | undefined): void {
  if (reason !== undefined && reason.trim() === '') {
    throw new Error(`Control "${name}" needs a one-line reason for its interaction-only effect.`);
  }
}

/**
 * Reads output rather than React identity, including native input state and CSS-only changes.
 * @sideEffect Reads the mounted DOM and computed styles.
 */
function readControlSnapshot(root: Element): string {
  const overlays = [...document.body.children].filter(
    element =>
      !root.contains(element) &&
      !element.contains(root) &&
      (element.matches('[data-overlay-container]') || element.querySelector('[data-rac]') !== null)
  );
  return JSON.stringify([readNode(root), ...overlays.map(readNode)]);
}

function chooseAlternate(controlName: string, argType: StrictArgTypes[string], current: unknown): unknown {
  const control = argType.control;
  const config = typeof control === 'object' ? control : {};
  const type = typeof control === 'string' ? control : config.type;
  switch (type) {
    case 'boolean':
      return !current;
    case 'number':
    case 'range':
      return chooseNumber(current, config, controlName);
    case 'color':
      return current === '#ff0000' ? '#0000ff' : '#ff0000';
    case 'date':
      return changeDate(current);
    default:
      return changeValue(current);
  }
}

function chooseNumber(
  current: unknown,
  config: {type?: string; min?: number; max?: number; step?: number},
  controlName: string
): number {
  const base = typeof current === 'number' ? current : (config.min ?? 0);
  const step = config.step ?? 1;
  const min = config.min ?? -Infinity;
  const max = config.max ?? Infinity;
  const increase = base + step;
  const alternate = increase <= max ? increase : base - step;
  if (alternate < min || alternate > max) {
    throw new Error(
      `Control "${controlName}" has no alternate in range. Widen its bounds or hide it with controls.include.`
    );
  }
  return alternate;
}

function changeDate(current: unknown): number {
  const dayMs = 86_400_000;
  return Number(current ?? 0) + dayMs;
}

function changeValue(current: unknown): unknown {
  if (typeof current === 'string') {
    return `${current} changed`;
  }
  if (Array.isArray(current)) {
    return [...current, 'Changed'];
  }
  if (current !== undefined && typeof current === 'object') {
    return {...current, controlCheck: 'changed'};
  }
  return 'Changed';
}

/** @sideEffect Reads native state and computed styles. */
function readNode(node: Node): unknown {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (!(node instanceof Element) || node.matches('script, style')) {
    return undefined;
  }
  const style = getComputedStyle(node);
  const attributes = [...node.attributes]
    .filter(
      attribute =>
        !['id', 'for', 'aria-controls', 'aria-describedby', 'aria-labelledby', 'style'].includes(
          attribute.name
        )
    )
    .map(attribute => [attribute.name, attribute.value.replace(/react-aria[\w-]+/g, 'react-aria-id')])
    .toSorted(([first], [second]) => first.localeCompare(second));
  return {
    tag: node.tagName,
    attributes,
    style: [
      style.display,
      style.visibility,
      style.color,
      style.backgroundColor,
      style.fontSize,
      style.fontWeight,
      style.width,
      style.height,
      style.padding,
      style.borderRadius,
      style.position,
      style.top,
      style.left
    ],
    value:
      node instanceof HTMLInputElement ||
      node instanceof HTMLSelectElement ||
      node instanceof HTMLTextAreaElement
        ? node.value
        : undefined,
    isChecked: node instanceof HTMLInputElement ? node.checked : undefined,
    children: [...node.childNodes].map(readNode)
  };
}
