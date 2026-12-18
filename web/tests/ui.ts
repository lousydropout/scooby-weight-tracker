import { fireEvent, screen, within } from "./render";

export function button(name: string | RegExp, root?: HTMLElement) {
  return (root ? within(root) : screen).getByRole("button", { name });
}
export const click = (name: string | RegExp, root?: HTMLElement) =>
  fireEvent.click(button(name, root));
export const input = (name: string | RegExp, value: string) => {
  const el = screen.getByLabelText(name);
  (el instanceof HTMLSelectElement ? fireEvent.change : fireEvent.input)(el, {
    target: { value },
  });
};
export const dialog = () => screen.getByRole("dialog");
export const photoFile = () =>
  new File(["pixels"], "pet.jpg", { type: "image/jpeg" });
