// Share one observer per album. Let fleeting rows pass during a fling,
// without delaying the first screen or making slow drags wait for scrollend.
const listeners = new Map<Element, (on: boolean) => void>();
let observer: IntersectionObserver | undefined;
let last = -Infinity;
const scroll = () => {
  last = performance.now();
};
export function watchTile(el: Element, toggle: (on: boolean) => void) {
  if (!listeners.size) {
    window.addEventListener("scroll", scroll, { passive: true });
    observer = window.IntersectionObserver
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries)
              listeners.get(entry.target)?.(entry.isIntersecting);
          },
          { rootMargin: "300px" },
        )
      : undefined;
  }
  let timer: number | undefined;
  listeners.set(el, (on) => {
    clearTimeout(timer);
    if (on && performance.now() - last < 90)
      timer = window.setTimeout(() => toggle(true), 65);
    else toggle(on);
  });
  if (observer) observer.observe(el);
  else toggle(true);
  return () => {
    clearTimeout(timer);
    listeners.delete(el);
    observer?.unobserve(el);
    if (!listeners.size) {
      observer?.disconnect();
      observer = undefined;
      last = -Infinity;
      window.removeEventListener("scroll", scroll);
    }
  };
}
