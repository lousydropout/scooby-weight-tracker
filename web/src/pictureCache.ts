// Keep a bounded set of previews in memory only. Store the pending promise
// to coalesce requests, and never reinsert a response after sign-out.
const images = new Map<string, Promise<string>>();
const previews = new Map<string, string>();
let session = 0;
export const pictureSession = () => session;
export function clearPictures() {
  session++;
  images.clear();
  previews.clear();
}
export function rememberThumb(key: string, url: string) {
  previews.set(key, url);
  if (previews.size > 96) previews.delete(previews.keys().next().value!);
}
export function cachedThumb(key: string) {
  return previews.get(key);
}
export function buffered(key: string, load: () => Promise<string>) {
  const hit = images.get(key);
  const task =
    hit ??
    load().catch((error) => {
      if (images.get(key) === task) images.delete(key);
      throw error;
    });
  images.delete(key);
  images.set(key, task);
  if (images.size > 12) images.delete(images.keys().next().value!);
  return task;
}
