import { strToU8, zipSync } from "fflate";
import { dateOf, type Reading } from "./data";
import { dayOf, chronological, type PhotoMeta } from "./gallery";
import * as api from "./api";

function csv(rows: string[][]) {
  function field(value: string) {
    // Quotes alone don't stop spreadsheets from evaluating a formula.
    const safe = /^[\s\uFEFF]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(value)
      ? "'" + value
      : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return (
    "\uFEFF" + rows.map((row) => row.map(field).join(",")).join("\r\n") + "\r\n"
  );
}

export function weightsCsv(title: string, rows: Reading[]) {
  return csv([
    ["Profile", "Local date", "Timestamp (UTC)", "Weight", "Unit", "Note"],
    ...rows
      .filter((r) => !r.deleted)
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((r) => [title, dayOf(dateOf(r)), r.at, r.weight, "lb", r.note]),
  ]);
}

export const partSize = 100;
export function exportPhotos(rows: Reading[], images: PhotoMeta[]) {
  const gallery = images
    .filter((i) => !i.deleted)
    .sort((a, b) => a.day.localeCompare(b.day) || chronological(a, b))
    .map((i) => ({ ...i, legacy: false }));
  const attachments = rows
    .filter((r) => !r.deleted && r.hasPhoto)
    .map((r) => ({
      id: r.id,
      day: dayOf(dateOf(r)),
      legacy: true,
      original: undefined,
      version: r.version,
      caption: r.note,
      captured: "",
      favorite: false,
    }));
  return [...gallery, ...attachments].sort((a, b) =>
    a.day.localeCompare(b.day),
  );
}

type PhotoList = ReturnType<typeof exportPhotos>;
export function originalParts(photos: PhotoList) {
  const parts: PhotoList[] = [];
  let bytes = 0;
  for (const p of photos) {
    if (!p.original) continue;
    if (
      !parts.length ||
      parts.at(-1)!.length === partSize ||
      bytes + p.original.size > 32 * 1024 * 1024
    ) {
      parts.push([]);
      bytes = 0;
    }
    parts.at(-1)!.push(p);
    bytes += p.original.size;
  }
  return parts;
}
export async function archive(
  profile: string,
  title: string,
  photos: PhotoList,
  signal: AbortSignal,
  progress: (n: number) => void,
  part = 0,
  originals = false,
) {
  if (!photos.length || photos.length > partSize)
    throw Error("Choose a photo part.");
  const files: Record<string, Uint8Array> = {};
  const index = [
    [
      "Profile",
      "Filename",
      "Gallery date",
      "Captured",
      "Caption or note",
      "Favorite",
      "Source",
    ],
  ];
  const names = photos.map((p, i) => {
    const prefix =
      p.day + "-" + String(part * partSize + i + 1).padStart(3, "0");
    const file =
      originals && p.original
        ? prefix + "-" + p.original.filename.replace(/[\\/:*?"<>|]/g, "_")
        : prefix + ".jpg";
    index.push([
      title,
      file,
      p.day,
      p.captured,
      p.caption,
      p.favorite ? "Yes" : "No",
      p.legacy ? "Weigh-in" : "Gallery",
    ]);
    return file;
  });
  let next = 0,
    done = 0,
    failed = false;
  async function worker() {
    try {
      while (!failed && next < photos.length) {
        signal.throwIfAborted();
        const i = next++,
          p = photos[i];
        if (originals) {
          const blob = await api.originalFile(profile, p, signal);
          signal.throwIfAborted();
          if (failed) return;
          files[names[i]] = new Uint8Array(await blob.arrayBuffer());
          progress(++done);
          continue;
        }
        const data = p.legacy
          ? await api.photo(profile, p.id)
          : await api.galleryPhoto(profile, p.id);
        signal.throwIfAborted();
        if (failed) return;
        files[names[i]] = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        progress(++done);
      }
    } catch (e) {
      failed = true;
      throw e;
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  signal.throwIfAborted();
  const fresh = await api.history(profile);
  signal.throwIfAborted();
  const current = new Set(
    exportPhotos(fresh.records, fresh.images ?? []).map(key),
  );
  function key(p: PhotoList[number]) {
    return [p.legacy, p.id, p.version, p.day, p.favorite].join("/");
  }
  if (photos.some((p) => !current.has(key(p))))
    throw Error("Photos changed during export. Refresh history and try again.");
  files["photos.csv"] = strToU8(csv(index));
  return zipSync(files, { level: 0 });
}
