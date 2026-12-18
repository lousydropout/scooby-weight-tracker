// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { createMachine, fromCallback } from "xstate";
import { createEffect, Show } from "solid-js";
import { render, screen, fireEvent } from "./render";
import { bindRef, cell, createMachineActor, watch } from "../src/reactive";

it("runs one actor per mount, reflects snapshots, and stops invoked work on disposal", () => {
  const start = vi.fn(),
    stop = vi.fn();
  const task = createMachine({
    invoke: {
      src: fromCallback(() => {
        start();
        return stop;
      }),
    },
    initial: "ready",
    states: { ready: { on: { RUN: "busy" } }, busy: {} },
  });
  function Control(props: { name: string }) {
    const [state, send] = createMachineActor(task);
    return (
      <button onClick={() => send({ type: "RUN" })}>
        {props.name} {String(state().value)}
      </button>
    );
  }
  const { rerender, unmount } = render(Control, { name: "First" });
  fireEvent.click(screen.getByRole("button", { name: "First ready" }));
  rerender({ name: "Second" });
  expect(screen.getByRole("button", { name: "Second busy" })).toBeVisible();
  expect(start).toHaveBeenCalledOnce();
  expect(stop).not.toHaveBeenCalled();
  unmount();
  expect(stop).toHaveBeenCalledOnce();
});
it("runs an effect only when its selected inputs change and cleans up when unmounted", () => {
  const run = vi.fn(),
    dispose = vi.fn();
  function Watcher(props: { id: string; other: number }) {
    createEffect(
      watch(() => [props.id]),
      () => {
        run(props.id);
        return dispose;
      },
    );
    return null;
  }
  const { rerender, unmount } = render(Watcher, { id: "a", other: 1 });
  rerender({ id: "a", other: 2 });
  expect(run).toHaveBeenCalledOnce();
  rerender({ id: "b", other: 2 });
  expect(run.mock.calls).toEqual([["a"], ["b"]]);
  expect(dispose).toHaveBeenCalledOnce();
  unmount();
  expect(dispose).toHaveBeenCalledTimes(2);
});
it("releases a conditional element ref and rebinds it on the next mount", () => {
  const ref = cell<HTMLInputElement>(null);
  function Form(props: { visible: boolean }) {
    return (
      <Show when={props.visible}>
        <input ref={bindRef(ref)} />
      </Show>
    );
  }
  const { rerender, unmount } = render(Form, { visible: true });
  const input = screen.getByRole("textbox");
  expect(ref.current).toBe(input);
  rerender({ visible: false });
  expect(ref.current).toBeNull();
  rerender({ visible: true });
  expect(ref.current).toBe(screen.getByRole("textbox"));
  expect(ref.current).not.toBe(input);
  unmount();
  expect(ref.current).toBeNull();
});
