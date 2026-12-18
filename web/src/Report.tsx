import { createSignal, createEffect, createMemo } from "solid-js";
import { watch } from "./reactive";
import { useDownload } from "./flows/job";
import { dayInput, parseDay, preset } from "./dates";
import { type Reading, dateOf, formatDay } from "./data";
import { type PhotoMeta, dayOf, dayDate } from "./gallery";
import { thumbnailCache } from "./thumbnails";
import type { Entry } from "./care";
import type { Milestone } from "./memoryData";
import type { PetDetails } from "./pets";
import { Sheet } from "./Sheet";
import * as api from "./api";
function Picture(props: {
  image: PhotoMeta;
  load: ReturnType<typeof thumbnailCache>;
}) {
  const [src, set] = createSignal<string | null>();
  createEffect(
    watch(() => [props.image, props.load]),
    ([image, load]) => load(image, set),
  );
  return (
    <>
      {src() ? (
        <img src={src()!} alt="" />
      ) : (
        <span aria-hidden="true">{src() === null ? "Unavailable" : "…"}</span>
      )}
    </>
  );
}
export default function Report(props: {
  title: string;
  profile: string;
  today: string;
  entries: Entry[];
  images: PhotoMeta[];
  rows: Reading[];
  pet?: PetDetails;
  visits: Milestone[];
  close: () => void;
  authFailed: (e: unknown) => boolean;
}) {
  const [from, start] = createSignal(
    dayInput(
      preset(
        {
          start: parseDay("1900-01-01"),
          end: parseDay(props.today),
        },
        6,
      ).start,
    ),
  );
  const [to, end] = createSignal(props.today);
  const [notes, include] = createSignal(false);
  const [chosen, select] = createSignal<string[]>([]);
  const [limit, more] = createSignal(12);
  const download = useDownload(props.authFailed);
  const [url, setUrl] = createSignal("");
  const load = createMemo(() => thumbnailCache(props.profile));
  createEffect(
    watch(() => [download.result]),
    ([file]) => {
      if (!file) {
        setUrl("");
        return;
      }
      const href = URL.createObjectURL(file);
      setUrl(href);
      return () => URL.revokeObjectURL(href);
    },
  );
  const inRange = (s: string) => s >= from() && s <= to();
  const history = createMemo(() =>
    props.rows
      .filter((r) => !r.deleted && inRange(dayOf(dateOf(r))))
      .sort((a, b) => +dateOf(a) - +dateOf(b)),
  );
  const care = createMemo(() =>
    props.entries.filter(
      (e) =>
        !e.deleted && (inRange(e.day) || (e.kind === "medication" && e.active)),
    ),
  );
  const vet = createMemo(() => props.visits.filter((e) => inRange(e.day)));
  const gallery = createMemo(() =>
    props.images
      .filter((i) => !i.deleted && inRange(i.day))
      .sort((a, b) => b.day.localeCompare(a.day)),
  );
  function reset() {
    select([]);
    more(12);
    download.send({
      type: "RESET",
    });
  }
  function prepare() {
    download.send({
      type: "START",
      async run(signal, progress) {
        const { vetPdf } = await import("./vetPdf");
        signal.throwIfAborted();
        const photos = [];
        const selected = gallery().filter((i) => chosen().includes(i.id));
        for (const p of selected) {
          signal.throwIfAborted();
          photos.push({
            jpeg: await api.galleryPhoto(props.profile, p.id),
            day: p.day,
          });
          progress(photos.length);
        }
        signal.throwIfAborted();
        const file = await vetPdf({
          from: from(),
          to: to(),
          title: props.title,
          details: [
            props.pet?.breed,
            props.pet?.birthday &&
              "Born " + formatDay(dayDate(props.pet.birthday)),
          ]
            .filter(Boolean)
            .join("   ·   "),
          rows: history(),
          care: care(),
          visits: vet(),
          photos,
          notes: notes(),
        });
        signal.throwIfAborted();
        const fresh = await api.history(props.profile);
        signal.throwIfAborted();
        const stale = (
          list: {
            id: string;
            version: number;
          }[],
          current: {
            id: string;
            version: number;
            deleted: boolean;
          }[] = [],
        ) =>
          list.some(
            (e) =>
              !current.some(
                (q) => q.id === e.id && !q.deleted && q.version === e.version,
              ),
          );
        if (
          stale(history(), fresh.records) ||
          stale(care(), fresh.care) ||
          stale(vet(), fresh.milestones) ||
          stale(selected, fresh.images) ||
          props.pet?.version !== fresh.petDetails?.[props.profile]?.version
        )
          throw Error(
            "Records changed. Refresh before preparing another report.",
          );
        return file;
      },
    });
  }
  return (
    <Sheet title="Vet report" busy={download.busy} close={props.close}>
      <p>
        {props.title} · Weight history, health entries, vet milestones and all
        current medications including dosage. The PDF is created on this device.
      </p>
      {url() ? (
        <div class="vet-download">
          <p>Keep the downloaded copy private.</p>
          <a
            class="primary"
            href={url()}
            download={"Pet-health-" + to() + ".pdf"}
          >
            Download PDF
          </a>
          <button
            class="link"
            onClick={() =>
              download.send({
                type: "RESET",
              })
            }
          >
            Change report
          </button>
        </div>
      ) : (
        <form
          class="care-form"
          onSubmit={(e) => {
            e.preventDefault();
            void prepare();
          }}
        >
          <fieldset disabled={download.busy}>
            <div class="care-split">
              <label>
                From
                <input
                  type="date"
                  min="1900-01-01"
                  max={to()}
                  value={from()}
                  required
                  onInput={(e) => {
                    reset();
                    start(e.target.value);
                  }}
                />
              </label>
              <label>
                Through
                <input
                  type="date"
                  min={from()}
                  max="9999-12-31"
                  value={to()}
                  required
                  onInput={(e) => {
                    reset();
                    end(e.target.value);
                  }}
                />
              </label>
            </div>
            <small>
              {history().length}{" "}
              {history().length === 1 ? "weigh-in" : "weigh-ins"} ·{" "}
              {care().length + vet().length} health{" "}
              {care().length + vet().length === 1 ? "record" : "records"}
            </small>
            <button
              type="button"
              class="care-toggle"
              aria-pressed={notes() ? "true" : "false"}
              onClick={() => include(!notes())}
            >
              Include notes <strong>{notes() ? "On" : "Off"}</strong>
            </button>
            {!!gallery().length && (
              <details>
                <summary>Choose photos ({chosen().length}/6)</summary>
                <div class="vet-grid">
                  {gallery()
                    .slice(0, limit())
                    .map((p) => (
                      <button
                        type="button"
                        disabled={
                          !chosen().includes(p.id) && chosen().length >= 6
                        }
                        aria-pressed={
                          chosen().includes(p.id) ? "true" : "false"
                        }
                        onClick={() =>
                          select(
                            chosen().includes(p.id)
                              ? chosen().filter((id) => id !== p.id)
                              : [...chosen(), p.id],
                          )
                        }
                      >
                        <Picture load={load()} image={p} />
                        {formatDay(dayDate(p.day))}
                      </button>
                    ))}
                </div>
                {gallery().length > limit() && (
                  <button
                    type="button"
                    class="link"
                    onClick={() => more(limit() + 12)}
                  >
                    More photos
                  </button>
                )}
              </details>
            )}
          </fieldset>
          {download.error && <p role="alert">{download.error}</p>}
          <button
            class="primary"
            disabled={
              download.busy ||
              !(
                history().length +
                care().length +
                vet().length +
                chosen().length
              )
            }
          >
            {download.busy
              ? chosen().length && download.progress < chosen().length
                ? "Preparing photos · " +
                  download.progress +
                  " / " +
                  chosen().length
                : "Preparing…"
              : "Prepare PDF"}
          </button>
          {download.busy && (
            <button
              type="button"
              class="link"
              onClick={() =>
                download.send({
                  type: "CANCEL",
                })
              }
            >
              Cancel report
            </button>
          )}
        </form>
      )}
    </Sheet>
  );
}
