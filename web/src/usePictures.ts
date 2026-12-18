import { createSignal, createMemo, createEffect } from "solid-js";
import { watch, RefObject } from "./reactive";
import type { Picture } from "./playback";
import { thumbnailCache } from "./thumbnails";
import { buffered, cachedThumb } from "./pictureCache";
import { jpegUrl } from "./gallery";
import * as api from "./api";
export function pictureKey(profile: string, row?: Picture) {
  return row ? profile + "/" + row.id + "/" + row.version : "";
}
export function usePictures(props: {
  profile: string;
  current?: Picture;
  next?: Picture;
  previous?: Picture;
  frame?: RefObject<HTMLElement | null>;
}) {
  const [medium, resize] = createSignal<boolean | null>(
    props.frame ? null : false,
  );
  const [thumb, show] = createSignal<{
    id: string;
    src: string;
  }>();
  const [loaded, setLoaded] = createSignal<{
    id: string;
    src: string | null;
  }>();
  const [attempt, setAttempt] = createSignal(0);
  const key = createMemo(() => pictureKey(props.profile, props.current));
  createEffect(
    watch(() => [props.frame, !!props.current]),
    ([frame]) => {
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
    },
  );
  const suffix = createMemo(() => (medium() ? "/medium" : "/large"));
  const id = createMemo(() => key() + suffix());
  createEffect(
    watch(() => [
      props.profile,
      props.current,
      props.next,
      props.previous,
      id(),
      attempt(),
      suffix(),
      medium(),
      props.frame,
      key(),
    ]),
    ([
      profile,
      current,
      next,
      previous,
      requestId,
      ,
      sizeSuffix,
      useMedium,
      frame,
      cacheKey,
    ]) => {
      if (useMedium === null && frame?.current) return;
      let stale = false;
      let unsubscribe: (() => void) | undefined;
      const timer = setTimeout(() => {
        if (current && !current.legacy && !cachedThumb(cacheKey)) {
          unsubscribe = thumbnailCache(profile)(current, (url) => {
            if (!stale && url)
              show({
                id: cacheKey,
                src: url,
              });
          });
        }
      }, 180);
      function request(row: Picture) {
        return buffered(pictureKey(profile, row) + sizeSuffix, async () =>
          jpegUrl(
            row.legacy
              ? await api.photo(profile, row.id)
              : useMedium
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
          setLoaded(
            src
              ? {
                  id: requestId,
                  src,
                }
              : undefined,
          );
          for (const row of [next, previous])
            if (row && row.id !== current?.id)
              void request(row).catch(() => {});
        })
        .catch(() => {
          if (!stale)
            setLoaded({
              id: requestId,
              src: null,
            });
        });
      return () => {
        stale = true;
        clearTimeout(timer);
        unsubscribe?.();
      };
    },
  );
  const src = createMemo(() =>
    loaded()?.id === id() ? loaded()!.src : undefined,
  );
  return {
    get src() {
      return src();
    },
    get preview() {
      return src() === undefined
        ? (cachedThumb(key()) ??
            (thumb()?.id === key() ? thumb()!.src : undefined))
        : undefined;
    },
    retry: () => {
      setLoaded(undefined);
      setAttempt((n) => n + 1);
    },
  };
}
