import { assign, fromPromise, setup } from "xstate";
import * as api from "../api";
import type { HistoryPage } from "../data";

export type TrackerPage = HistoryPage & {
  health?: boolean;
  confirmation?: string;
  insights?: boolean;
  activity?: boolean;
};
export function denied(error: unknown) {
  return (
    error instanceof api.ApiError &&
    (error.status === 401 || error.status === 403)
  );
}
async function home(signal: AbortSignal): Promise<TrackerPage> {
  const target = location.hash.match(/^#care=(scooby|pet-[0-9a-f-]{36})$/)?.[1];
  if (target) {
    const page = await api.history(target).catch((e) => {
      signal.throwIfAborted();
      if (denied(e)) throw e;
      return api.history();
    });
    signal.throwIfAborted();
    window.history.replaceState(null, "", location.pathname + location.search);
    return { ...page, health: page.profile === target };
  }
  const page = await api.history("scooby");
  signal.throwIfAborted();
  return page.petDetails?.scooby?.archived ? api.history(page.viewer) : page;
}
export const sessionMachine = setup({
  types: {} as {
    context: { page?: TrackerPage; logoutFailed: boolean };
    events:
      | { type: "OPEN" | "LOGOUT" | "EXPIRED" }
      | { type: "SWITCH"; page: TrackerPage };
  },
  actors: {
    load: fromPromise<TrackerPage>(({ signal }) => home(signal)),
    logout: fromPromise(() => api.logout()),
  },
  actions: { reset: () => {}, forget: () => api.clearAccess() },
}).createMachine({
  initial: "loading",
  context: { logoutFailed: false },
  states: {
    loading: {
      invoke: {
        src: "load",
        onDone: {
          target: "ready",
          actions: assign({ page: ({ event }) => event.output }),
        },
        onError: [
          {
            guard: ({ event }) => denied(event.error),
            target: "login",
            actions: "forget",
          },
          { target: "failed" },
        ],
      },
    },
    failed: { on: { OPEN: "loading" } },
    login: {
      entry: [assign({ page: undefined, logoutFailed: false }), "reset"],
      on: { OPEN: "loading" },
    },
    ready: {
      on: {
        SWITCH: {
          actions: assign({
            page: ({ event }) => event.page,
            logoutFailed: false,
          }),
        },
        EXPIRED: { target: "login", actions: "forget" },
        LOGOUT: {
          target: "signingOut",
          actions: assign({ logoutFailed: false }),
        },
      },
    },
    signingOut: {
      invoke: {
        src: "logout",
        onDone: "login",
        onError: { target: "ready", actions: assign({ logoutFailed: true }) },
      },
    },
  },
});

// The form supplies operations through closures. Codes, challenge strings and
// tokens stay out of machine events, context and any recorded transition paths.
export function createSignIn(services: {
  request: () => Promise<void>;
  verify: () => Promise<void>;
  complete: () => void;
}) {
  return setup({
    types: {} as {
      events: { type: "REQUEST" | "CHANGE" | "VERIFY" };
      context: { wait: number; error: string };
    },
    actors: {
      request: fromPromise(services.request),
      verify: fromPromise(services.verify),
    },
    actions: { complete: services.complete },
  }).createMachine({
    initial: "email",
    context: { wait: 0, error: "" },
    states: {
      email: { id: "enterEmail", on: { REQUEST: "sending" } },
      sending: {
        entry: assign({ error: "" }),
        invoke: {
          src: "request",
          onDone: { target: "code", actions: assign({ wait: 45 }) },
          onError: {
            target: "email",
            actions: assign({
              error: ({ event }) => (event.error as Error).message,
            }),
          },
        },
      },
      code: {
        type: "parallel",
        states: {
          cooldown: {
            initial: "checking",
            states: {
              checking: {
                always: [
                  {
                    guard: ({ context }) => context.wait > 0,
                    target: "waiting",
                  },
                  { target: "ready" },
                ],
              },
              waiting: {
                after: {
                  1000: {
                    target: "checking",
                    actions: assign({
                      wait: ({ context }) => context.wait - 1,
                    }),
                  },
                },
              },
              ready: {},
            },
          },
          form: {
            initial: "editing",
            states: {
              editing: {
                on: {
                  CHANGE: {
                    target: "#enterEmail",
                    actions: assign({ error: "", wait: 0 }),
                  },
                  REQUEST: {
                    guard: ({ context }) => !context.wait,
                    target: "#resend",
                  },
                  VERIFY: "verifying",
                },
              },
              verifying: {
                entry: assign({ error: "" }),
                invoke: {
                  src: "verify",
                  onDone: "#signedIn",
                  onError: {
                    target: "editing",
                    actions: assign({
                      error: ({ event }) => (event.error as Error).message,
                    }),
                  },
                },
              },
            },
          },
        },
      },
      resending: {
        id: "resend",
        entry: assign({ error: "" }),
        invoke: {
          src: "request",
          onDone: { target: "code", actions: assign({ wait: 45 }) },
          onError: {
            target: "code",
            actions: assign({
              error: ({ event }) => (event.error as Error).message,
            }),
          },
        },
      },
      signedIn: { id: "signedIn", type: "final", entry: "complete" },
    },
  });
}
