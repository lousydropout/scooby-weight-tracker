import { setup, fromPromise, assign } from "xstate";
export async function latestBuild(signal: AbortSignal) {
  const response = await fetch("/index.html", {
    signal,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) throw Error("Update check failed");
  const version = (await response.text()).match(
    /<meta name="scooby-version" content="([0-9a-f]{10})"/,
  )?.[1];
  if (!version) throw Error("Missing version");
  return version;
}
export const updatesMachine = setup({
  types: {} as {
    input: { version: string };
    context: { version: string; next: string };
    events: { type: "CHECK" | "OFFLINE" | "DISMISS" };
  },
  actors: { check: fromPromise<string>(({ signal }) => latestBuild(signal)) },
}).createMachine({
  initial: "idle",
  context: ({ input }) => ({ version: input.version, next: "" }),
  on: { CHECK: ".checking", OFFLINE: ".offline" },
  states: {
    idle: {},
    offline: {},
    current: {},
    failed: {},
    checking: {
      on: { CHECK: {} },
      after: { 10000: "failed" },
      invoke: {
        src: "check",
        onDone: [
          {
            guard: ({ context, event }) => context.version === event.output,
            target: "current",
            actions: assign({ next: "" }),
          },
          {
            target: "available",
            actions: assign({ next: ({ event }) => event.output }),
          },
        ],
        onError: "failed",
      },
    },
    available: { on: { DISMISS: "dismissed" } },
    dismissed: {},
  },
});
