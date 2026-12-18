import { rememberThumb, cachedThumb, pictureSession } from "./pictureCache";
import * as api from "./api";
import { jpegUrl, type PhotoMeta } from "./gallery";

// Share thumbnails with the viewer, keyed by profile, photo and version.
export function thumbnailCache(profile: string) {
  type Listener = (url: string | null) => void;
  type Job = { id: string; listeners: Set<Listener>; running: boolean };
  const session = pictureSession();
  const queue = new Map<string, Job>();

  let active = 0;
  function drain() {
    if (session !== pictureSession()) return;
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
          if (url && session === pictureSession()) {
            rememberThumb(key, url);
          }
          job.listeners.forEach((receive) => receive(url));
          drain();
        });
    }
  }
  return (image: PhotoMeta, receive: Listener) => {
    const key = profile + "/" + image.id + "/" + image.version;
    const hit = cachedThumb(key);
    if (hit) {
      rememberThumb(key, hit);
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
