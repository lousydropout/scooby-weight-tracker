import { useState, useEffect, useRef } from "react";
import type { Picture } from "./playback";
import * as api from "./api";

export function pictureKey(profile: string, row?: Picture) {
  return row ? profile + "/" + row.id + "/" + row.version : "";
}

// Buffer only the displayed picture and its successor. Never keep private
// images in local storage or display a late response over another reading.
export function usePictures(
  profile: string,
  current?: Picture,
  next?: Picture,
) {
  const requests = useRef(new Map<string, Promise<string | null>>());
  const [loaded, setLoaded] = useState<{ id: string; src: string | null }>();
  const [attempt, setAttempt] = useState(0);
  const id = pictureKey(profile, current),
    upcoming = pictureKey(profile, next);
  useEffect(() => {
    let stale = false;
    const cache = requests.current;
    for (const k of cache.keys())
      if (k !== id && k !== upcoming) cache.delete(k);
    function request(k: string, row: Picture) {
      const task =
        cache.get(k) ??
        (row.legacy
          ? api.photo(profile, row.id)
          : api.galleryPhoto(profile, row.id)
        )
          .then((image) => "data:image/jpeg;base64," + image)
          .catch(() => null);
      cache.set(k, task);
      return task;
    }
    if (current)
      request(id, current).then((src) => {
        if (!stale) setLoaded({ id, src });
      });
    else setLoaded(undefined);
    if (next) request(upcoming, next);
    return () => {
      stale = true;
    };
  }, [profile, current, next, id, upcoming, attempt]);
  return {
    src: loaded?.id === id ? loaded.src : undefined,
    retry: () => {
      requests.current.delete(id);
      setLoaded(undefined);
      setAttempt((n) => n + 1);
    },
  };
}
