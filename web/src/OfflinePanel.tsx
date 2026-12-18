import { untrack, createSignal, Show, For } from "solid-js";
import { Sheet } from "./Sheet";
import { Editor as Weight } from "./Editor";
import { Editor as Review } from "./Health";
import { Exercise } from "./Exercise";
import ImportPhotos, { type Selection } from "./ImportPhotos";
import { people } from "./weigh";
import { dayOf } from "./gallery";
import { nameOf } from "./data";
import type { CareFields } from "./care";
import { QueueContext, type Offline } from "./offline";
import "./offline.css";

export default function OfflinePanel(props: {
  local: Offline;
  profile?: string;
}) {
  const local = props.local;
  const [target, select] = createSignal(
    untrack(() => props.profile) ?? "scooby",
  );
  const [form, edit] = createSignal<"weight" | "exercise">();
  const [review, setReview] = createSignal<CareFields>();
  const [batch, choose] = createSignal<Selection>();
  const [confirm, ask] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, report] = createSignal("");
  async function save(fn: () => Promise<void>) {
    if (busy()) return;
    setBusy(true);
    report("");
    try {
      await fn();
      ask("");
    } catch (e) {
      report(
        e instanceof Error
          ? e.message
          : "Couldn’t save. Check available storage and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  function close() {
    edit(undefined);
    report("");
  }
  return (
    <QueueContext value={() => local.queue}>
      <Sheet title="Offline recording" busy={busy()} close={local.close}>
        <div class="offline-panel">
          <Show
            when={local.owner()}
            fallback={
              <>
                <p>
                  Save new weights, exercise and photos on this phone when
                  you’re offline. History stays online.
                </p>
                <small>
                  Anyone who can open Scooby on this phone can access pending
                  entries. Original photos may include location data. Clearing
                  site data can erase unsynced entries.
                </small>
                <p>
                  Keep Scooby open when you reconnect. It syncs under your
                  account and removes each local copy after confirmation.
                </p>
                <button
                  class="primary"
                  disabled={busy() || !local.online() || !!local.error()}
                  onClick={() => save(local.enable)}
                >
                  {busy() ? "Setting up…" : "Enable offline recording"}
                </button>
              </>
            }
          >
            {(owner) => {
              const profile = () =>
                owner().profiles.includes(target())
                  ? target()
                  : owner().profiles[0];
              const name = (id: string) => nameOf(id, owner().pets);
              const title = () => name(profile());
              return (
                <>
                  <small>
                    Set up for {name(owner().viewer)} ·{" "}
                    {local.online() ? "Online" : "Offline"}
                  </small>
                  <label>
                    Record for
                    <select
                      value={profile()}
                      onChange={(e) => select(e.currentTarget.value)}
                    >
                      {owner().profiles.map((id) => (
                        <option value={id}>{name(id)}</option>
                      ))}
                    </select>
                  </label>
                  <div class="offline-actions">
                    <button class="primary" onClick={() => edit("weight")}>
                      Log weight
                    </button>
                    {owner().pets[profile()] && (
                      <button onClick={() => edit("exercise")}>
                        Record exercise
                      </button>
                    )}
                    <label class="pick-offline">
                      Choose photos
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        onChange={(e) => {
                          const files = Array.from(e.currentTarget.files ?? []);
                          e.currentTarget.value = "";
                          if (files.length)
                            choose(files.map((file) => ({ file, day: "" })));
                        }}
                      />
                    </label>
                  </div>
                  <strong role="status">
                    {local.items().length} pending ·{" "}
                    {local.busy()
                      ? "Syncing…"
                      : local.waiting()
                        ? "Retrying soon"
                        : local.items().length
                          ? "Saved on this phone"
                          : "Up to date"}
                  </strong>
                  {local.items().length > 0 && (
                    <>
                      <small>
                        Keep Scooby open and sign in as {name(owner().viewer)}{" "}
                        when online. Clearing site data can erase these entries.
                      </small>
                      {local.online() && !props.profile ? (
                        <button onClick={local.close}>Reconnect to sync</button>
                      ) : (
                        local.online() &&
                        !local.busy() && (
                          <button onClick={local.retry}>Retry sync</button>
                        )
                      )}
                    </>
                  )}
                  <For each={local.items()}>
                    {(item) => (
                      <div class="offline-entry">
                        <div>
                          <b>{name(item.profile)}</b>
                          <small>{item.label}</small>
                        </div>
                        {confirm() === item.id ? (
                          <>
                            <small>
                              Remove the local copy? This can’t be undone.
                              Anything already synced will stay in history.
                            </small>
                            <button onClick={() => ask("")}>Keep</button>
                            <button
                              class="danger"
                              disabled={busy() || local.busy()}
                              onClick={() => save(() => local.discard(item.id))}
                            >
                              Discard local copy
                            </button>
                          </>
                        ) : (
                          <button
                            disabled={busy() || local.busy()}
                            onClick={() => ask(item.id)}
                          >
                            Discard
                          </button>
                        )}
                      </div>
                    )}
                  </For>
                  {props.profile && (
                    <button
                      disabled={
                        busy() || local.busy() || !!local.items().length
                      }
                      onClick={() => save(local.disable)}
                    >
                      Turn off offline recording
                    </button>
                  )}
                  {form() === "weight" && (
                    <Sheet title="Log weight" busy={busy()} close={close}>
                      <Weight
                        page={{
                          ...owner(),
                          profile: profile(),
                          records: [],
                          images: [],
                        }}
                        busy={busy()}
                        error={error()}
                        commit={(body, id) =>
                          save(async () => {
                            await local.queue(id, body);
                            close();
                          })
                        }
                      />
                    </Sheet>
                  )}
                  {form() === "exercise" && (
                    <Exercise
                      title={title()}
                      close={close}
                      finish={(draft) => {
                        close();
                        setReview(draft);
                      }}
                    />
                  )}
                  {review() && (
                    <Review
                      viewer={owner().viewer}
                      family={people(owner())}
                      profile={profile()}
                      today={dayOf(new Date())}
                      draft={{ value: review()!, recorded: true }}
                      updated={() => {}}
                      authFailed={() => false}
                      close={() => setReview(undefined)}
                    />
                  )}
                  {batch() && (
                    <ImportPhotos
                      profile={profile()}
                      title={title()}
                      history={{
                        counts: new Map(),
                        dates: [],
                        unavailable: true,
                      }}
                      batch={batch()!}
                      sync={async () => {}}
                      authFailed={() => false}
                      close={() => choose(undefined)}
                      done={() => choose(undefined)}
                    />
                  )}
                </>
              );
            }}
          </Show>
          {(error() || local.error()) && (
            <p role="alert">{error() || local.error()}</p>
          )}
        </div>
      </Sheet>
    </QueueContext>
  );
}
