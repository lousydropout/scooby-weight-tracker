// Safari exposes the current launch mode, not the other Home Screen copies.
export const dismissalKey = "scooby.iosInstallDismissed";

type Device = Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints"> & {
  standalone?: boolean;
};

export function isIOSBrowser(device: Device, standalone: boolean) {
  if (standalone || device.standalone) return false;
  return (
    /iPhone|iPad|iPod/i.test(device.userAgent) ||
    // iPadOS requests desktop sites by default.
    (device.platform === "MacIntel" && device.maxTouchPoints > 1)
  );
}

export function promptDismissed() {
  try {
    return window.localStorage.getItem(dismissalKey) === "1";
  } catch {
    return false;
  }
}

export function rememberDismissal() {
  try {
    window.localStorage.setItem(dismissalKey, "1");
  } catch {
    // In restricted browsers local state still hides the prompt for this visit.
  }
}
