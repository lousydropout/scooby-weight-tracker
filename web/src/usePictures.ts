import { useState, useEffect, useLayoutEffect, type RefObject } from "react";
import type { Picture } from "./playback";
import { thumbnailCache } from "./thumbnails";
import { buffered, cachedThumb } from "./pictureCache";
import { jpegUrl } from "./gallery";
import * as api from "./api";

export function pictureKey(profile: string, row?: Picture) {
  return row ? profile + "/" + row.id + "/" + row.version : "";
}

export function usePictures(
  profile: string,
  current?: Picture,
  next?: Picture,
  previous?: Picture,
  frame?: RefObject<HTMLElement | null>,
) {
  const [medium, resize] = useState<boolean | null>(frame ? null : false);
  const [thumb, show] = useState<{ id: string; src: string }>();
  const [loaded, setLoaded] = useState<{ id: string; src: string | null }>();
  const [attempt, setAttempt] = useState(0);
  const key = pictureKey(profile, current);
  useLayoutEffect(() => {
    const node = frame?.current;
    if (!node) return;
    function measure() {
      const { width, height } = node!.getBoundingClientRect();
      const edge = Math.max(width, height) * window.devicePixelRatio;
      resize(edge > 0 && edge <= 900);
    }
    // A presentation dialog opens later in the same commit. Measure it once visible.
    if (node.getBoundingClientRect().width) measure();
    else
      void Promise.resolve().then(() => {
        if (frame?.current === node) measure();
      });
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [frame, !!current]);
  const suffix = medium ? "/medium" : "/large";
  const id = key + suffix;
  useEffect(() => {
    if (medium === null && frame?.current) return;
    let stale = false;
    let unsubscribe: (() => void) | undefined;
    const timer = setTimeout(() => {
      if (current && !current.legacy && !cachedThumb(key)) {
        unsubscribe = thumbnailCache(profile)(current, (url) => {
          if (!stale && url) show({ id: key, src: url });
        });
      }
    }, 180);
    function request(row: Picture) {
      return buffered(pictureKey(profile, row) + suffix, async () =>
        jpegUrl(
          row.legacy
            ? await api.photo(profile, row.id)
            : medium
              ? await api.galleryPhoto(profile, row.id, false, row.version)
              : await api.galleryPhoto(profile, row.id),
        ),
      );
    }
    // Let the visible photo finish first so prefetch never competes with it.
    const ready = current ? request(current) : Promise.resolve(undefined);
    ready
      .finally(() => clearTimeout(timer))
      .then((src) => {
        if (stale) return;
        setLoaded(src ? { id, src } : undefined);
        for (const row of [next, previous])
          if (row && row.id !== current?.id) void request(row).catch(() => {});
      })
      .catch(() => {
        if (!stale) setLoaded({ id, src: null });
      });
    return () => {
      stale = true;
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, [
    profile,
    current,
    next,
    previous,
    id,
    attempt,
    suffix,
    medium,
    frame,
    key,
  ]);
  const src = loaded?.id === id ? loaded.src : undefined;
  return {
    src,
    preview:
      src === undefined
        ? (cachedThumb(key) ?? (thumb?.id === key ? thumb.src : undefined))
        : undefined,
    retry: () => {
      setLoaded(undefined);
      setAttempt((n) => n + 1);
    },
  };
}
