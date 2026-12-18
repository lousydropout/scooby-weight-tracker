import { useMachine } from "@xstate/react";
import { createJob } from "./flows/job";
import { useEffect, useRef, useState } from "react";
import { FolderOpenIcon, ImagesIcon } from "@phosphor-icons/react";
import { Sheet } from "./Sheet";
import { maxPhotoBytes, taken } from "./prepare";
import { parseDay } from "./dates";
import { formatDay } from "./data";
import { dayDate, captureLabel } from "./gallery";
import type { Selection } from "./ImportPhotos";

// Index the five calendar days around each weigh-in once per scan. A tie
// goes to the earlier weigh-in. A file appears only once even in overlapping windows.
export function matchWindow(dates: string[]) {
  const days = new Map<number, { day: string; distance: number }>();
  for (const day of dates) {
    const n = parseDay(day);
    for (let offset = -2; offset <= 2; offset++) {
      const prior = days.get(n + offset);
      const distance = Math.abs(offset);
      if (
        !prior ||
        distance < prior.distance ||
        (distance === prior.distance && day < prior.day)
      )
        days.set(n + offset, { day, distance });
    }
  }
  return days;
}

type Match = { file: File; captured: string; day: string; distance: number };
type Results = {
  matches: Match[];
  undated: File[];
  outside: number;
  skipped: number;
};

export const searchMachine = createJob<Results>();
function Preview({ file }: { file: File }) {
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    img.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={img} alt="" loading="lazy" />;
}

export default function FindPhotos({
  title,
  dates,
  close,
  review,
}: {
  title: string;
  dates: string[];
  close: () => void;
  review: (items: Selection) => void;
}) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [state, send] = useMachine(searchMachine);
  const { result: results, error } = state.context;
  const [count, setCount] = useState(0);
  const progress = state.matches("running")
    ? "Checking " + (state.context.progress || 1) + " of " + count + "…"
    : "";
  const [showUndated, setShowUndated] = useState(false);
  const [picked, setPicked] = useState(new Set<File>());
  const [page, setPage] = useState(0);
  const size = 24;
  function scan(input: HTMLInputElement) {
    const list = Array.from(input.files ?? []);
    input.value = "";
    if (!list.length || state.matches("running")) return;
    setCount(list.length);
    send({
      type: "START",
      async run(signal, report) {
        const days = matchWindow(dates);
        const found: Results = {
          matches: [],
          undated: [],
          outside: 0,
          skipped: 0,
        };
        for (const [i, file] of list.entries()) {
          signal.throwIfAborted();
          if (i % 10 === 0) report(i + 1);
          if (
            file.size > maxPhotoBytes ||
            !(
              file.type.startsWith("image/") ||
              /\.(jpe?g|png|heic|heif|avif|webp)$/i.test(file.name)
            )
          ) {
            found.skipped++;
            continue;
          }
          const captured = await taken(file);
          if (!captured) {
            found.undated.push(file);
            continue;
          }
          const match = days.get(parseDay(captured.slice(0, 10)));
          if (match) found.matches.push({ file, captured, ...match });
          else found.outside++;
        }
        signal.throwIfAborted();
        return found;
      },
    });
  }

  const matches = results?.matches ?? [];
  const undated = results?.undated ?? [];
  const visible = showUndated
    ? undated.map((file) => ({ file, captured: "", day: "", distance: 0 }))
    : matches;
  const selected = () => [
    ...matches.filter((m) => picked.has(m.file)),
    ...undated
      .filter((file) => picked.has(file))
      .map((file) => ({ file, day: "", captured: "" })),
  ];
  return (
    <Sheet title="Find matching photos" busy={false} close={close}>
      {error && <p role="alert">{error}</p>}
      {progress ? (
        <>
          <p role="status">{progress}</p>
          <button
            className="link"
            onClick={() => {
              send({ type: "CANCEL" });
              close();
            }}
          >
            Cancel search
          </button>
        </>
      ) : !results ? (
        <>
          <p>
            Find pictures taken on {title}’s weigh-in days or up to two days
            before or after.
          </p>
          <p>
            Scooby checks only the photos you choose on this device. You’ll
            review matches before uploading.
          </p>
          <input
            type="file"
            ref={files}
            hidden
            multiple
            accept="image/*"
            aria-label="Photos to search"
            onChange={(e) => scan(e.currentTarget)}
          />
          <button className="primary" onClick={() => files.current?.click()}>
            <ImagesIcon />
            Choose photos to search
          </button>
          {"webkitdirectory" in document.createElement("input") && (
            <>
              <input
                type="file"
                ref={folder}
                hidden
                multiple
                webkitdirectory=""
                aria-label="Folder to search"
                onChange={(e) => scan(e.currentTarget)}
              />
              <button className="link" onClick={() => folder.current?.click()}>
                <FolderOpenIcon />
                Choose folder and subfolders
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <p role="status">
            {matches.length
              ? matches.length + (matches.length === 1 ? " match" : " matches")
              : "No matches"}{" "}
            for {title}. {results.outside} outside the date range.{" "}
            {undated.length} without a readable date.{" "}
            {results.skipped > 0 &&
              results.skipped + " non-images or large files skipped."}
          </p>
          {undated.length > 0 && (
            <>
              {!matches.length && undated.length <= size && !showUndated && (
                <button
                  className="primary"
                  onClick={() =>
                    review(
                      undated.map((file) => ({ file, day: "", captured: "" })),
                    )
                  }
                >
                  Choose dates for {undated.length}{" "}
                  {undated.length === 1 ? "photo" : "photos"}
                </button>
              )}
              <button
                className="link"
                onClick={() => {
                  setPage(0);
                  setShowUndated(!showUndated);
                }}
              >
                {showUndated
                  ? "Back to search results"
                  : "Select undated photos"}
              </button>
            </>
          )}
          {visible.length > 0 && (
            <>
              <p>
                {showUndated
                  ? "Choose undated photos to include. You’ll assign dates in review."
                  : "Choose photos to review. Scooby suggests the closest weigh-in for each. You can change the date before uploading."}
              </p>
              {visible
                .slice(page * size, (page + 1) * size)
                .map(({ file, captured, day, distance }, i) => (
                  <label key={page * size + i} className="match-row">
                    <Preview file={file} />
                    <span>
                      <b>{captureLabel(captured)}</b>{" "}
                      <small>
                        {!day
                          ? "Choose date in review"
                          : distance
                            ? formatDay(dayDate(day)) +
                              " weigh-in · " +
                              distance +
                              (distance === 1 ? " day" : " days") +
                              " apart"
                            : "Same-day weigh-in"}
                      </small>{" "}
                      <small>{file.name}</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={picked.has(file)}
                      onChange={() => {
                        const next = new Set(picked);
                        if (next.has(file)) next.delete(file);
                        else next.add(file);
                        setPicked(next);
                      }}
                    />
                  </label>
                ))}
              {visible.length > size && (
                <div className="row spread">
                  <button
                    className="link"
                    disabled={!page}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </button>
                  <small>
                    {page + 1} / {Math.ceil(visible.length / size)}
                  </small>
                  <button
                    className="link"
                    disabled={(page + 1) * size >= visible.length}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
          <button
            className="link"
            onClick={() => {
              send({ type: "RESET" });
              setShowUndated(false);
              setPage(0);
              setPicked(new Set());
            }}
          >
            Search again
          </button>
          {(visible.length > 0 || picked.size > 0) && (
            <div className="import-bar">
              <button
                className="primary"
                disabled={!picked.size}
                onClick={() => review(selected())}
              >
                Review {picked.size} {picked.size === 1 ? "photo" : "photos"}
              </button>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}
