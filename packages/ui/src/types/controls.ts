/*
 * Types.
 */

export type ControlAvailability = 'enabled' | 'disabled';

/** A mutation callback may be omitted only while its control is disabled. */
export type ControlInteraction<
  Mutation extends (...args: never[]) => void,
  Callback extends string = 'onChange'
> =
  | ({readonly isDisabled?: boolean} & {
      readonly [Key in Callback]: Mutation;
    })
  | ({readonly isDisabled: true} & {
      readonly [Key in Callback]?: never;
    });

export type NativePress =
  | {beforeHydration?: 'adopt'; onPress: () => void}
  | {beforeHydration: 'external'; onPress?: () => void}
  | {
      /** The control replacing this native face owns adoption of its queued press. */
      beforeHydration: 'handoff';
      id: string;
      onPress?: never;
    };
