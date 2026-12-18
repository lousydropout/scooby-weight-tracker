// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchTile } from "../src/watchTile";
let notify: (el: Element, on: boolean) => void;
const disconnect = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(
        receive: (entries: Partial<IntersectionObserverEntry>[]) => void,
      ) {
        notify = (target, isIntersecting) =>
          receive([{ target, isIntersecting }]);
      }
      observe() {}
      unobserve() {}
      disconnect = disconnect;
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
});
it("shares one observer, defers a moving tile and cancels a fleeting request", () => {
  const a = document.createElement("span"),
    b = document.createElement("span");
  const first = vi.fn(),
    second = vi.fn();
  const stopA = watchTile(a, first),
    stopB = watchTile(b, second);
  notify(a, true);
  expect(first).toHaveBeenCalledWith(true);
  window.dispatchEvent(new Event("scroll"));
  notify(b, true);
  vi.advanceTimersByTime(40);
  expect(second).not.toHaveBeenCalled();
  notify(b, false);
  vi.advanceTimersByTime(60);
  expect(second.mock.calls).toEqual([[false]]);
  stopA();
  expect(disconnect).not.toHaveBeenCalled();
  stopB();
  expect(disconnect).toHaveBeenCalledTimes(1);
});
it("shows a settled tile but never starts a pending request after disposal", () => {
  const el = document.createElement("div"),
    change = vi.fn();
  const stop = watchTile(el, change);
  window.dispatchEvent(new Event("scroll"));
  notify(el, true);
  vi.advanceTimersByTime(65);
  expect(change).toHaveBeenCalledWith(true);
  notify(el, false);
  notify(el, true);
  stop();
  vi.advanceTimersByTime(100);
  expect(change.mock.calls).toEqual([[true], [false]]);
});
it("falls back to immediate requests if observation is unavailable", () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  const change = vi.fn();
  const stop = watchTile(document.createElement("div"), change);
  expect(change).toHaveBeenCalledWith(true);
  stop();
});
