import { fireEvent, screen, within } from "@testing-library/react";

export function button(name: string | RegExp, root?: HTMLElement) {
  return (root ? within(root) : screen).getByRole("button", { name });
}
export const click = (name: string | RegExp, root?: HTMLElement) =>
  fireEvent.click(button(name, root));
export const input = (name: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
export const dialog = () => screen.getByRole("dialog");
export const photoFile = () =>
  new File(["pixels"], "pet.jpg", { type: "image/jpeg" });
