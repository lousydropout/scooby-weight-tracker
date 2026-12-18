import { onSettled, createEffect, createMemo } from "solid-js";
import { createMachineActor, watch } from "../reactive";
import { assign, setup } from "xstate";

type Frame = {
  position: string;
  next?: string;
  delay: number;
  waiting: boolean;
};
type TransportEvent =
  | ({ type: "FRAME" } & Frame)
  | { type: "PLAY" | "PAUSE" | "HIDE" | "REPLAY" }
  | { type: "SEEK"; position: string };

export const playbackMachine = setup({
  types: {} as {
    context: { position: string; delay: number; next?: string };
    events: TransportEvent;
  },
  delays: { duration: ({ context }) => context.delay },
}).createMachine({
  id: "transport",
  initial: "paused",
  context: { position: "", delay: 0 },
  on: {
    SEEK: {
      target: ".paused",
      actions: assign({ position: ({ event }) => event.position }),
    },
    REPLAY: { target: ".buffering", actions: assign({ position: "" }) },
    PAUSE: ".paused",
    HIDE: ".paused",
    FRAME: [
      { guard: ({ context, event }) => event.position !== context.position },
      { guard: ({ event }) => event.next === undefined, target: ".paused" },
      { guard: ({ event }) => event.waiting, target: ".buffering" },
      {
        target: ".playing",
        reenter: true,
        actions: assign({
          delay: ({ event }) => event.delay,
          next: ({ event }) => event.next,
        }),
      },
    ],
  },
  states: {
    paused: { on: { PLAY: "buffering", FRAME: {} } },
    buffering: {},
    playing: {
      after: {
        duration: {
          target: "buffering",
          actions: assign({ position: ({ context }) => context.next! }),
        },
      },
    },
  },
});

// Both the presentation and video preview report the next frame only when
// their current image is ready. XState owns the timer and cancels it on exit.
export function useTransport() {
  const [state, send] = createMachineActor(playbackMachine);
  onSettled(() => {
    function visibility() {
      if (document.hidden) send({ type: "HIDE" });
    }
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  });
  return {
    get position() {
      return state().context.position;
    },
    get playing() {
      return !state().matches("paused");
    },
    send,
  };
}
export function useFrame(
  transport: ReturnType<typeof useTransport>,
  frame: () => [string | undefined, number, boolean],
) {
  const args = createMemo(frame);
  const next = createMemo(() => args()[0]),
    delay = createMemo(() => args()[1]),
    waiting = createMemo(() => args()[2]);
  createEffect(
    watch(() => [
      transport.playing,
      transport.send,
      transport.position,
      next(),
      delay(),
      waiting(),
    ]),
    ([playing, send, position, nextId, ms, loading]) => {
      if (playing)
        send({
          type: "FRAME",
          position: position,
          next: nextId,
          delay: ms,
          waiting: loading,
        });
    },
  );
}
