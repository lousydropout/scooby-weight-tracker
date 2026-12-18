import { assign, fromPromise, setup, type OutputFrom } from "xstate";
import * as api from "../api";
import type { HistoryPage } from "../data";
import type { PetChange, PetDetails } from "../pets";
import { weightMachine, type WeightRequest } from "./weights";

type Profile = { profile: string; viewer: string };
type Create = { name: string; token: string };
type Context = Profile & {
  offline: boolean;
  destination?: string;
  create?: Create;
  change?: PetChange;
  weight?: WeightRequest;
  confirmation?: string;
};
type Event =
  | {
      type:
        | "REFRESH"
        | "INVALIDATE"
        | "LOGOUT"
        | "REVOKE_FAILED"
        | "OFFLINE"
        | "ONLINE";
    }
  | { type: "SWITCH"; destination: string }
  | { type: "CREATE"; create: Create }
  | { type: "CHANGE"; change: PetChange }
  | { type: "WEIGHT"; weight: WeightRequest };

// Reading history can be interrupted. Foreground operations are exclusive.
// Exiting an invoked state drops late completions, including late auth errors.
export const profileMachine = setup({
  types: {} as {
    input: Profile & { offline: boolean };
    events: Event;
    context: Context;
  },
  actors: {
    refresh: fromPromise<HistoryPage, Profile>(async ({ input, signal }) => {
      const page = await api.history(input.profile);
      signal.throwIfAborted();
      return page.petDetails?.[input.profile]?.archived
        ? api.history(input.viewer)
        : page;
    }),
    history: fromPromise<HistoryPage, string>(({ input }) =>
      api.history(input),
    ),
    add: fromPromise<string, Create>(({ input }) =>
      api.addPet(input.name, input.token),
    ),
    change: fromPromise<PetDetails, PetChange>(({ input }) =>
      api.changePet(input),
    ),
    weight: weightMachine,
  },
  actions: {
    refreshed: (_args, _page: HistoryPage) => {},
    opened: (
      _args,
      _result: { page: HistoryPage; confirmation?: string; switched: boolean },
    ) => {},
    edited: (_args, _pet: PetDetails) => {},
    measured: (_args, _result: OutputFrom<typeof weightMachine>) => {},
    failure: (
      _args,
      _failure: {
        error: unknown;
        stage: "refresh" | "switch" | "added" | "change";
      },
    ) => {},
    startWrite: () => {},
    clearError: () => {},
    logout: () => {},
  },
}).createMachine({
  id: "profile",
  initial: "available",
  context: ({ input }) => input,
  on: {
    OFFLINE: { actions: assign({ offline: true }) },
    ONLINE: { actions: assign({ offline: false }) },
  },
  states: {
    available: {
      entry: assign({
        create: undefined,
        destination: undefined,
        change: undefined,
        weight: undefined,
        confirmation: undefined,
      }),
      initial: "idle",
      states: {
        idle: {},
        refreshing: {
          invoke: {
            src: "refresh",
            input: ({ context }) => context,
            onDone: {
              target: "idle",
              actions: {
                type: "refreshed",
                params: ({ event }) => event.output,
              },
            },
            onError: {
              target: "idle",
              actions: {
                type: "failure",
                params: ({ event }) => ({
                  stage: "refresh" as const,
                  error: event.error,
                }),
              },
            },
          },
        },
      },
      on: {
        REFRESH: { target: ".refreshing", reenter: true },
        INVALIDATE: ".idle",
        SWITCH: {
          guard: ({ context, event }) => event.destination !== context.profile,
          target: "opening",
          actions: assign({ destination: ({ event }) => event.destination }),
        },
        CREATE: {
          target: "adding",
          actions: [
            "clearError",
            assign({ create: ({ event }) => event.create }),
          ],
        },
        CHANGE: {
          target: "changing",
          actions: [
            "clearError",
            assign({ change: ({ event }) => event.change }),
          ],
        },
        WEIGHT: {
          guard: ({ context, event }) =>
            event.weight.profile === context.profile,
          target: "weighing",
          actions: [
            "startWrite",
            assign({ weight: ({ event }) => event.weight }),
          ],
        },
        LOGOUT: { target: "signingOut", actions: ["clearError", "logout"] },
      },
    },
    adding: {
      invoke: {
        src: "add",
        input: ({ context }) => context.create!,
        onDone: {
          target: "opening",
          actions: assign({ destination: ({ event }) => event.output }),
        },
        onError: {
          target: "available",
          actions: {
            type: "failure",
            params: ({ event }) => ({
              stage: "change" as const,
              error: event.error,
            }),
          },
        },
      },
    },
    changing: {
      invoke: {
        src: "change",
        input: ({ context }) => context.change!,
        onDone: [
          {
            guard: ({ context }) => context.change!.action === "editPet",
            target: "available",
            actions: { type: "edited", params: ({ event }) => event.output },
          },
          {
            target: "opening",
            actions: assign({
              destination: ({ context, event }) =>
                event.output.archived ? context.viewer : context.change!.id,
              confirmation: ({ event }) =>
                event.output.name +
                (event.output.archived ? " archived" : " restored"),
            }),
          },
        ],
        onError: {
          target: "available",
          actions: {
            type: "failure",
            params: ({ event }) => ({
              stage: "change" as const,
              error: event.error,
            }),
          },
        },
      },
    },
    opening: {
      invoke: {
        src: "history",
        input: ({ context }) => context.destination!,
        onDone: {
          target: "available",
          actions: {
            type: "opened",
            params: ({ context, event }) => ({
              page: event.output,
              confirmation: context.confirmation,
              switched: !context.create && !context.change,
            }),
          },
        },
        onError: {
          target: "available",
          actions: {
            type: "failure",
            params: ({ context, event }) => ({
              stage: context.create
                ? ("added" as const)
                : context.change
                  ? ("change" as const)
                  : ("switch" as const),
              error: event.error,
            }),
          },
        },
      },
    },
    weighing: {
      invoke: {
        src: "weight",
        input: ({ context }) => context.weight!,
        onDone: {
          target: "available",
          actions: { type: "measured", params: ({ event }) => event.output },
        },
      },
    },
    signingOut: { on: { REVOKE_FAILED: "available" } },
  },
});
