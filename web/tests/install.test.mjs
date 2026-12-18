import { test } from "vitest";
import assert from "node:assert/strict";
import {
  dismissalKey,
  isIOSBrowser,
  promptDismissed,
  rememberDismissal,
} from "../src/install.ts";

const phone = {
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) Mobile/15E148 Safari/604.1",
  platform: "iPhone",
  maxTouchPoints: 5,
  standalone: false,
};
const desktop = {
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15",
  platform: "MacIntel",
  maxTouchPoints: 0,
};

test("iPhone browsers and both iPad user agent modes are eligible", () => {
  assert.equal(isIOSBrowser(phone, false), true);
  assert.equal(
    isIOSBrowser(
      {
        ...phone,
        userAgent: "Mozilla/5.0 (iPad; CPU OS 16_4 like Mac OS X)",
        platform: "iPad",
      },
      false,
    ),
    true,
  );
  assert.equal(isIOSBrowser({ ...desktop, maxTouchPoints: 5 }, false), true);
});
test("Home Screen launches are hidden with either iOS launch signal", () => {
  assert.equal(isIOSBrowser({ ...phone, standalone: true }, false), false);
  assert.equal(isIOSBrowser(phone, true), false);
  assert.equal(
    isIOSBrowser({ ...desktop, maxTouchPoints: 5, standalone: true }, false),
    false,
  );
});
test("Mac, Android and touch PCs don't see the iOS prompt", () => {
  assert.equal(isIOSBrowser(desktop, false), false);
  assert.equal(
    isIOSBrowser(
      { userAgent: "Android", platform: "Linux armv8l", maxTouchPoints: 5 },
      false,
    ),
    false,
  );
  assert.equal(
    isIOSBrowser(
      { userAgent: "Windows NT", platform: "Win32", maxTouchPoints: 10 },
      false,
    ),
    false,
  );
});
test("only a dismissal flag persists in this browser", (t) => {
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    },
  };
  t.onTestFinished(() => {
    delete globalThis.window;
  });
  assert.equal(promptDismissed(), false);
  rememberDismissal();
  assert.equal(promptDismissed(), true);
  assert.deepEqual([...store], [[dismissalKey, "1"]]);
});
test("storage restrictions do not interrupt sign-in or dismissing", (t) => {
  globalThis.window = {
    get localStorage() {
      throw new Error("Storage denied");
    },
  };
  t.onTestFinished(() => {
    delete globalThis.window;
  });
  assert.equal(promptDismissed(), false);
  assert.doesNotThrow(rememberDismissal);
});
