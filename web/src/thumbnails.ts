import * as api from "./api";
import { jpegUrl, type PhotoMeta } from "./gallery";

// One gallery owns this cache. No persistent storage, no sharing across profiles.
export function thumbnailCache(profile: string) {
  type Listener = (url: string | null) => void;
  type Job = { id: string; listeners: Set<Listener>; running: boolean };
  const queue = new Map<string, Job>();
  const cache = new Map<string, string>();
  let active = 0;
  function drain() {
    for (const [key, job] of queue) {
      if (active >= 5) break;
      if (job.running) continue;
      job.running = true;
      active++;
      api
        .galleryPhoto(profile, job.id, true)
        .then(jpegUrl)
        .catch(() => null)
        .then((url) => {
          active--;
          queue.delete(key);
          if (url) {
            cache.set(key, url);
            if (cache.size > 96) cache.delete(cache.keys().next().value!);
          }
          job.listeners.forEach((receive) => receive(url));
          drain();
        });
    }
  }
  return (image: PhotoMeta, receive: Listener) => {
    const key = image.id + "/" + image.version;
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      receive(hit);
      return () => {};
    }
    const job = queue.get(key) ?? {
      id: image.id,
      listeners: new Set<Listener>(),
      running: false,
    };
    job.listeners.add(receive);
    queue.set(key, job);
    drain();
    return () => {
      job.listeners.delete(receive);
      if (!job.listeners.size && !job.running) queue.delete(key);
    };
  };
}
