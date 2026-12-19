import { assign, fromPromise, setup } from "xstate";
import { device } from "../api";
import { pushKey } from "../pushKey";

async function subscription(enable: boolean, signal: AbortSignal) {
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active)
    throw Error("Refresh to finish installing Scooby and try again.");
  const manager = registration.pushManager;
  const current = await manager.getSubscription();
  signal.throwIfAborted();
  if (current || !enable) return current;
  return manager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: pushKey,
  });
}

// Permission, a local endpoint and a server registration are distinct.
// Only a user gesture may request permission or create an endpoint.
export function createPushMachine(walk: boolean) {
  return setup({
    types: {} as {
      input: { supported: boolean; granted: boolean };
      context: {
        supported: boolean;
        granted: boolean;
        enabled: boolean;
        error: string;
      };
      events: { type: "TOGGLE" } | { type: "CHECK"; granted: boolean };
    },
    actors: {
      check: fromPromise<boolean>(async ({ signal }) => {
        const sub = await subscription(false, signal);
        return sub
          ? device(walk ? "walkPushStatus" : "pushStatus", sub)
          : false;
      }),
      permission: fromPromise(async () => {
        if ((await Notification.requestPermission()) !== "granted")
          throw Error(
            "To receive alerts, allow notifications for Scooby in device settings.",
          );
      }),
      enable: fromPromise(async ({ signal }) => {
        const sub = await subscription(true, signal);
        signal.throwIfAborted();
        if (
          !sub ||
          !(await device(walk ? "enableWalkPush" : "enablePush", sub))
        )
          throw Error("Couldn’t save notification settings.");
      }),
      disable: fromPromise<string | undefined>(async ({ signal }) => {
        const sub = await subscription(false, signal);
        if (!sub) return;
        if (await device(walk ? "disableWalkPush" : "disablePush", sub))
          throw Error("Couldn’t turn off notifications. Try again.");
        // The server has already stopped sending even if device cleanup fails.
        try {
          // The browser has one endpoint shared by both opt-ins.
          if (!(await device(walk ? "pushStatus" : "walkPushStatus", sub)))
            await sub.unsubscribe();
        } catch {
          return "Alerts are off. Couldn’t remove the local subscription.";
        }
      }),
    },
  }).createMachine({
    initial: "starting",
    context: ({ input }) => ({ ...input, enabled: false, error: "" }),
    states: {
      starting: {
        always: [
          { guard: ({ context }) => !context.supported, target: "unsupported" },
          { guard: ({ context }) => context.granted, target: "checking" },
          { target: "ready" },
        ],
      },
      unsupported: {},
      checking: {
        invoke: {
          src: "check",
          onDone: {
            target: "ready",
            actions: assign({
              enabled: ({ event }) => event.output,
              error: "",
            }),
          },
          onError: {
            target: "ready",
            actions: assign({
              error: "Couldn’t check notifications. Reconnect and try again.",
            }),
          },
        },
      },
      ready: {
        on: {
          CHECK: [
            {
              guard: ({ event }) => event.granted,
              target: "checking",
              actions: assign({ granted: true }),
            },
            { actions: assign({ enabled: false, granted: false, error: "" }) },
          ],
          TOGGLE: [
            {
              guard: ({ context }) => context.enabled,
              target: "disabling",
              actions: assign({ error: "" }),
            },
            {
              guard: ({ context }) => context.granted,
              target: "enabling",
              actions: assign({ error: "" }),
            },
            { target: "requesting", actions: assign({ error: "" }) },
          ],
        },
      },
      requesting: {
        invoke: {
          src: "permission",
          onDone: { target: "enabling", actions: assign({ granted: true }) },
          onError: {
            target: "ready",
            actions: assign({
              error: ({ event }) => (event.error as Error).message,
            }),
          },
        },
      },
      enabling: {
        invoke: {
          src: "enable",
          onDone: { target: "ready", actions: assign({ enabled: true }) },
          onError: {
            target: "ready",
            actions: assign({
              error: ({ event }) => (event.error as Error).message,
            }),
          },
        },
      },
      disabling: {
        invoke: {
          src: "disable",
          onDone: {
            target: "ready",
            actions: assign({
              enabled: false,
              error: ({ event }) => event.output ?? "",
            }),
          },
          onError: {
            target: "ready",
            actions: assign({
              error: ({ event }) => (event.error as Error).message,
            }),
          },
        },
      },
    },
  });
}
export const pushMachine = createPushMachine(false);
export const walkPushMachine = createPushMachine(true);
