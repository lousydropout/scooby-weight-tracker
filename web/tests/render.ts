import { configure } from "@testing-library/dom";
import { createComponent, createSignal, flush, type Component } from "solid-js";
import { render as mount } from "@solidjs/web";
export { screen, fireEvent, within, waitFor } from "@testing-library/dom";

const owners = new Set<() => void>();
export function cleanup() {
  for (const unmount of owners) unmount();
}

export function act<T>(fn: () => T): T {
  const result = fn();
  flush();
  if (result instanceof Promise) return result.finally(() => flush()) as T;
  return result;
}
configure({ eventWrapper: act });

function inputs<P extends object>(initial: P) {
  const [read, set] = createSignal(() => initial);
  const props = new Proxy({} as P, {
    get: (_, key) => Reflect.get(read(), key),
    has: (_, key) => key in read(),
    ownKeys: () => Reflect.ownKeys(read()),
    getOwnPropertyDescriptor: (_, key) =>
      Reflect.getOwnPropertyDescriptor(read(), key),
  });
  return { props, rerender: (value: P) => act(() => set(() => value)) };
}

// Keep a single Solid owner across prop updates so draft and playback tests
// exercise the mounted component rather than recreating it.
export function render<P extends object = Record<string, never>>(
  view: Component<P>,
  initial?: NoInfer<P>,
) {
  const container = document.body.appendChild(document.createElement("div"));
  const { props, rerender } = inputs(initial ?? ({} as P));
  const dispose = mount(() => createComponent(view, props), container);
  function unmount() {
    owners.delete(unmount);
    dispose();
    container.remove();
    flush();
  }
  owners.add(unmount);
  flush();
  return { container, unmount, rerender };
}
export function renderHook<T, P extends object = Record<string, never>>(
  setup: (p: P) => T,
  opts?: { initialProps: P },
) {
  const result = {} as { current: T };
  const view = render<P>((props) => {
    result.current = setup(props);
    return null;
  }, opts?.initialProps);
  return { ...view, result };
}
