import { useDownload } from "./flows/job";
import { useEffect, useMemo, useState } from "react";
import { dayInput, parseDay, preset } from "./dates";
import { type Reading, dateOf, formatDay } from "./data";
import { type PhotoMeta, dayOf, dayDate } from "./gallery";
import { thumbnailCache } from "./thumbnails";
import type { Entry } from "./care";
import type { Milestone } from "./memoryData";
import type { PetDetails } from "./pets";
import { Sheet } from "./Sheet";
import * as api from "./api";

function Picture({
  image,
  load,
}: {
  image: PhotoMeta;
  load: ReturnType<typeof thumbnailCache>;
}) {
  const [src, set] = useState<string | null>();
  useEffect(() => load(image, set), [image, load]);
  return src ? (
    <img src={src} alt="" />
  ) : (
    <span>{src === null ? "Unavailable" : "…"}</span>
  );
}
export default function Report({
  title,
  profile,
  today,
  entries,
  images,
  rows,
  pet,
  visits,
  close,
  authFailed,
}: {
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
  const [from, start] = useState(() =>
    dayInput(
      preset({ start: parseDay("1900-01-01"), end: parseDay(today) }, 6).start,
    ),
  );
  const [to, end] = useState(today);
  const [notes, include] = useState(false);
  const [chosen, select] = useState<string[]>([]);
  const [limit, more] = useState(12);
  const { busy, error, result, send, progress: done } = useDownload(authFailed);
  const [url, setUrl] = useState("");
  const load = useMemo(() => thumbnailCache(profile), [profile]);
  useEffect(() => {
    if (!result) {
      setUrl("");
      return;
    }
    const href = URL.createObjectURL(result);
    setUrl(href);
    return () => URL.revokeObjectURL(href);
  }, [result]);
  const inRange = (s: string) => s >= from && s <= to;
  const history = rows
    .filter((r) => !r.deleted && inRange(dayOf(dateOf(r))))
    .sort((a, b) => +dateOf(a) - +dateOf(b));
  const care = entries.filter(
    (e) =>
      !e.deleted && (inRange(e.day) || (e.kind === "medication" && e.active)),
  );
  const vet = visits.filter((e) => inRange(e.day));
  const gallery = images
    .filter((i) => !i.deleted && inRange(i.day))
    .sort((a, b) => b.day.localeCompare(a.day));
  function reset() {
    select([]);
    more(12);
    send({ type: "RESET" });
  }
  function prepare() {
    send({
      type: "START",
      async run(signal, progress) {
        const { vetPdf } = await import("./vetPdf");
        signal.throwIfAborted();
        const photos = [];
        const selected = gallery.filter((i) => chosen.includes(i.id));
        for (const p of selected) {
          signal.throwIfAborted();
          photos.push({
            jpeg: await api.galleryPhoto(profile, p.id),
            day: p.day,
          });
          progress(photos.length);
        }
        signal.throwIfAborted();
        const file = await vetPdf({
          from,
          to,
          title,
          details: [
            pet?.breed,
            pet?.birthday && "Born " + formatDay(dayDate(pet.birthday)),
          ]
            .filter(Boolean)
            .join("   ·   "),
          rows: history,
          care,
          visits: vet,
          photos,
          notes,
        });
        signal.throwIfAborted();
        const fresh = await api.history(profile);
        signal.throwIfAborted();
        const stale = (
          list: { id: string; version: number }[],
          current: { id: string; version: number; deleted: boolean }[] = [],
        ) =>
          list.some(
            (e) =>
              !current.some(
                (q) => q.id === e.id && !q.deleted && q.version === e.version,
              ),
          );
        if (
          stale(history, fresh.records) ||
          stale(care, fresh.care) ||
          stale(vet, fresh.milestones) ||
          stale(selected, fresh.images) ||
          pet?.version !== fresh.petDetails?.[profile]?.version
        )
          throw Error(
            "Records changed. Refresh before preparing another report.",
          );
        return file;
      },
    });
  }
  return (
    <Sheet title="Vet report" busy={busy} close={close}>
      <p>
        {title} · Weight history, health entries, vet milestones and all current
        medications including dosage. The PDF is created on this device.
      </p>
      {url ? (
        <div className="vet-download">
          <p>Keep the downloaded copy private.</p>
          <a
            className="primary"
            href={url}
            download={"Pet-health-" + to + ".pdf"}
          >
            Download PDF
          </a>
          <button className="link" onClick={() => send({ type: "RESET" })}>
            Change report
          </button>
        </div>
      ) : (
        <form
          className="care-form"
          onSubmit={(e) => {
            e.preventDefault();
            void prepare();
          }}
        >
          <fieldset disabled={busy}>
            <div className="care-split">
              <label>
                From
                <input
                  type="date"
                  min="1900-01-01"
                  max={to}
                  value={from}
                  required
                  onChange={(e) => {
                    reset();
                    start(e.target.value);
                  }}
                />
              </label>
              <label>
                Through
                <input
                  type="date"
                  min={from}
                  max="9999-12-31"
                  value={to}
                  required
                  onChange={(e) => {
                    reset();
                    end(e.target.value);
                  }}
                />
              </label>
            </div>
            <small>
              {history.length} {history.length === 1 ? "weigh-in" : "weigh-ins"}{" "}
              · {care.length + vet.length} health{" "}
              {care.length + vet.length === 1 ? "record" : "records"}
            </small>
            <button
              type="button"
              className="care-toggle"
              aria-pressed={notes}
              onClick={() => include(!notes)}
            >
              Include notes <strong>{notes ? "On" : "Off"}</strong>
            </button>
            {!!gallery.length && (
              <details>
                <summary>Choose photos ({chosen.length}/6)</summary>
                <div className="vet-grid">
                  {gallery.slice(0, limit).map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      disabled={!chosen.includes(p.id) && chosen.length >= 6}
                      aria-pressed={chosen.includes(p.id)}
                      onClick={() =>
                        select(
                          chosen.includes(p.id)
                            ? chosen.filter((id) => id !== p.id)
                            : [...chosen, p.id],
                        )
                      }
                    >
                      <Picture load={load} image={p} />
                      {formatDay(dayDate(p.day))}
                    </button>
                  ))}
                </div>
                {gallery.length > limit && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => more(limit + 12)}
                  >
                    More photos
                  </button>
                )}
              </details>
            )}
          </fieldset>
          {error && <p role="alert">{error}</p>}
          <button
            className="primary"
            disabled={
              busy ||
              !(history.length + care.length + vet.length + chosen.length)
            }
          >
            {busy
              ? chosen.length && done < chosen.length
                ? "Preparing photos · " + done + " / " + chosen.length
                : "Preparing…"
              : "Prepare PDF"}
          </button>
          {busy && (
            <button
              type="button"
              className="link"
              onClick={() => send({ type: "CANCEL" })}
            >
              Cancel report
            </button>
          )}
        </form>
      )}
    </Sheet>
  );
}
