import { untrack, createSignal, Show, For } from "solid-js";
import { Sheet } from "./Sheet";
import { Editor as Weight } from "./Editor";
import { Editor as Review } from "./Health";
import { Exercise } from "./Exercise";
import ImportPhotos, { type Selection } from "./ImportPhotos";
import { people } from "./weigh";
import { dayOf } from "./gallery";
import { nameOf } from "./data";
import type { Checkpoint } from "./offlineStore";
import { duration, type CareFields } from "./care";
import { QueueContext, type Offline } from "./offline";
import { SyncDetails } from "./SyncDetails";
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
  const [resume, setResume] = createSignal<Checkpoint>();
  const [review, setReview] = createSignal<{
    value: CareFields;
    requestId?: string;
    recovered?: boolean;
    profile: string;
  }>();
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
    setResume(undefined);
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
                  offline. Recover unfinished exercise from checkpoints saved
                  every five seconds. History stays online.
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
                  <For each={local.walks()}>
                    {(walk) => (
                      <div class="unfinished">
                        <b>
                          {name(walk.profile)} · {walk.value.title}
                        </b>
                        <small>
                          {walk.value.day} · {walk.value.startTime} ·{" "}
                          {duration(walk.value.seconds!)}
                        </small>
                        {owner().pets[walk.profile] ? (
                          <>
                            <button
                              class="primary"
                              onClick={() =>
                                setReview({
                                  value: walk.value,
                                  requestId: walk.id,
                                  recovered: true,
                                  profile: walk.profile,
                                })
                              }
                            >
                              Review saved progress
                            </button>
                            {!walk.stopped &&
                              Date.now() - walk.start < 604800000 &&
                              Date.now() - walk.start >=
                                walk.value.seconds! * 1000 && (
                                <>
                                  <small>
                                    Resuming includes time away. GPS gaps stay
                                    blank.
                                  </small>
                                  <button
                                    onClick={() => {
                                      select(walk.profile);
                                      setResume(walk);
                                      edit("exercise");
                                    }}
                                  >
                                    Resume exercise
                                  </button>
                                </>
                              )}
                          </>
                        ) : (
                          <small>Restore this pet online before saving.</small>
                        )}
                        {confirm() === walk.id ? (
                          <div class="row spread">
                            <button onClick={() => ask("")}>Keep</button>
                            <button
                              class="danger"
                              onClick={() =>
                                save(() => local.checkpoint(walk.id))
                              }
                            >
                              Discard progress
                            </button>
                          </div>
                        ) : (
                          <button class="danger" onClick={() => ask(walk.id)}>
                            Discard unfinished exercise
                          </button>
                        )}
                      </div>
                    )}
                  </For>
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
                      : local.blocked()
                        ? "Sync paused"
                        : local.waiting()
                          ? "Retrying soon"
                          : local.items().length
                            ? local.items().some((i) => i.issue)
                              ? "Needs review"
                              : "Saved on this phone"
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
                        local.items().some((i) => !i.issue) &&
                        !local.busy() && (
                          <button onClick={local.retry}>Retry sync</button>
                        )
                      )}
                    </>
                  )}
                  <SyncDetails local={local} />
                  <For each={local.items()}>
                    {(item) => (
                      <div class="offline-entry">
                        <div>
                          <b>{name(item.profile)}</b>
                          <small>{item.label}</small>
                          {item.issue && (
                            <>
                              <small role="alert">{item.issue}</small>
                              <button
                                disabled={
                                  busy() || local.busy() || !local.online()
                                }
                                onClick={() => save(() => local.retryOne(item))}
                              >
                                Retry this entry
                              </button>
                            </>
                          )}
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
                        busy() ||
                        local.busy() ||
                        !!local.items().length ||
                        !!local.walks().length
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
                      profile={profile()}
                      resume={resume()}
                      close={close}
                      finish={(draft, requestId) => {
                        close();
                        setReview({
                          value: draft,
                          requestId,
                          profile: profile(),
                        });
                      }}
                    />
                  )}
                  {review() && (
                    <Review
                      viewer={owner().viewer}
                      family={people(owner())}
                      profile={review()!.profile}
                      today={dayOf(new Date())}
                      draft={{ ...review()!, recorded: true }}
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
