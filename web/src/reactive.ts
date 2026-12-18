import { createMemo, createSignal, onCleanup, onSettled } from "solid-js";
import {
  createActor,
  type ActorOptions,
  type ConditionalRequired,
  type IsNotNever,
  type RequiredActorOptionsKeys,
  type AnyStateMachine,
  type SnapshotFrom,
} from "xstate";

// One actor per mounted owner. Subscribe before the initial transition.
export function createMachineActor<M extends AnyStateMachine>(
  machine: M,
  ...[options]: ConditionalRequired<
    [
      options?: ActorOptions<M> & {
        [K in RequiredActorOptionsKeys<M>]: unknown;
      },
    ],
    IsNotNever<RequiredActorOptionsKeys<M>>
  >
) {
  const actor = createActor(machine, options);
  const [state, update] = createSignal<SnapshotFrom<M>>(() =>
    actor.getSnapshot(),
  );
  const subscription = actor.subscribe((value) => update(() => value));
  onCleanup(() => {
    subscription.unsubscribe();
    actor.stop();
  });
  onSettled(() => {
    actor.start();
  });
  return [state, actor.send.bind(actor), actor] as const;
}

// Suppress duplicate side effects when a snapshot changes but its relevant fields do not.
export function watch<const T extends readonly unknown[]>(read: () => T) {
  return createMemo(read, {
    equals: (prev, next) =>
      prev?.length === next.length &&
      prev.every((x, i) => Object.is(x, next[i])),
  });
}
export type RefObject<T> = { current: T };
export function cell<T>(value: T): RefObject<T>;
export function cell<T>(value: T | null): RefObject<T | null>;
export function cell<T>(value: T) {
  return { current: value };
}
export function bindRef<T extends Element>(
  ref: RefObject<T | null> | undefined,
) {
  let attached: T | undefined;
  onCleanup(() => {
    if (ref && ref.current === attached) ref.current = null;
  });
  return (el: T) => {
    if (ref) ref.current = attached = el;
  };
}
